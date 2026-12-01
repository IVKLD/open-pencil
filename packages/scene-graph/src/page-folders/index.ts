import type { SceneGraph } from '../graph'
import { readPluginData, withPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import { randomHex } from '../random'
import type { SceneNode } from '../types'
import type { PageFolder, PageFoldersState } from './schema'

export type { PageFolder, PageFoldersState } from './schema'

export const EMPTY_PAGE_FOLDERS_STATE: PageFoldersState = {
  folders: [],
  pageFolderIds: {},
  order: []
}

export interface PageTreeFolderNode<TPage = SceneNode> {
  kind: 'folder'
  id: string
  folder: PageFolder
  children: PageTreeNode<TPage>[]
}

export interface PageTreePageNode<TPage = SceneNode> {
  kind: 'page'
  id: string
  page: TPage
  folderId: string | null
}

export type PageTreeNode<TPage = SceneNode> = PageTreeFolderNode<TPage> | PageTreePageNode<TPage>

export interface PageTreeRow<TPage = SceneNode> {
  kind: 'folder' | 'page'
  id: string
  level: number
  folder?: PageFolder
  page?: TPage
  folderId?: string | null
  hasChildren: boolean
}

export function createPageFolderId(): string {
  return `pf:${randomHex(8)}`
}

export function isPageFolderDescendant(
  folders: readonly PageFolder[],
  ancestorId: string,
  candidateId: string
): boolean {
  if (ancestorId === candidateId) return true
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const visited = new Set<string>()
  let current = byId.get(candidateId)
  while (current?.parentId) {
    if (current.parentId === ancestorId) return true
    if (visited.has(current.id)) return false
    visited.add(current.id)
    current = byId.get(current.parentId)
  }
  return false
}

/** Ensures parent references are acyclic and every pageFolderId points to a known folder. */
export function sanitizePageFolders(state: PageFoldersState): PageFoldersState {
  const folderById = new Map(state.folders.map((folder) => [folder.id, folder]))
  const folders: PageFolder[] = state.folders.map((folder) => {
    if (!folder.parentId || !folderById.has(folder.parentId)) {
      return folder.parentId === null ? folder : { ...folder, parentId: null }
    }
    if (isPageFolderDescendant(state.folders, folder.id, folder.parentId)) {
      return { ...folder, parentId: null }
    }
    return folder
  })

  const pageFolderIds: Record<string, string> = {}
  for (const [pageId, folderId] of Object.entries(state.pageFolderIds)) {
    if (folderById.has(folderId)) {
      pageFolderIds[pageId] = folderId
    }
  }

  return {
    folders,
    pageFolderIds,
    order: [...state.order]
  }
}

export function readPageFolders(graph: SceneGraph): PageFoldersState {
  const raw = readPluginData(
    graph.getNode(graph.rootId)?.pluginData,
    OPEN_PENCIL_PLUGIN_DATA.pageFolders
  )
  return raw ? sanitizePageFolders(raw) : EMPTY_PAGE_FOLDERS_STATE
}

export function writePageFolders(graph: SceneGraph, state: PageFoldersState): void {
  const root = graph.getNode(graph.rootId)
  if (!root) return
  const sanitized = sanitizePageFolders(state)
  const isEmpty =
    sanitized.folders.length === 0 &&
    Object.keys(sanitized.pageFolderIds).length === 0 &&
    sanitized.order.length === 0
  graph.updateNode(root.id, {
    pluginData: withPluginData(
      root.pluginData,
      OPEN_PENCIL_PLUGIN_DATA.pageFolders,
      isEmpty ? undefined : structuredClone(sanitized)
    )
  })
}

/**
 * Builds a hierarchical tree of folders and pages while preserving the exact document order
 * of pages and never sorting pages or folders alphabetically.
 */
export function buildPageTree<TPage extends { id: string }>(
  pages: readonly TPage[],
  state: PageFoldersState
): PageTreeNode<TPage>[] {
  const clean = sanitizePageFolders(state)
  const orderIndex = new Map<string, number>()
  for (let i = 0; i < clean.order.length; i++) {
    const id = clean.order[i]
    if (!orderIndex.has(id)) orderIndex.set(id, i)
  }

  const foldersByParent = new Map<string | null, PageFolder[]>()
  for (const folder of clean.folders) {
    const parentId = folder.parentId ?? null
    const list = foldersByParent.get(parentId) ?? []
    list.push(folder)
    foldersByParent.set(parentId, list)
  }

  const pagesByParent = new Map<string | null, TPage[]>()
  for (const page of pages) {
    const parentId = clean.pageFolderIds[page.id] ?? null
    const list = pagesByParent.get(parentId) ?? []
    list.push(page)
    pagesByParent.set(parentId, list)
  }

  function buildChildren(parentId: string | null): PageTreeNode<TPage>[] {
    const childFolders: PageTreeFolderNode<TPage>[] = (foldersByParent.get(parentId) ?? []).map(
      (folder) => ({
        kind: 'folder',
        id: folder.id,
        folder,
        children: buildChildren(folder.id)
      })
    )
    const childPages: PageTreePageNode<TPage>[] = (pagesByParent.get(parentId) ?? []).map(
      (page) => ({
        kind: 'page',
        id: page.id,
        page,
        folderId: parentId
      })
    )

    // Keep childPages strictly in their graph.getPages() order; use `order` only to position
    // folders relative to pages and other folders.
    const childPageIds = new Set(childPages.map((p) => p.id))
    const folderOrder = [...childFolders].sort((a, b) => {
      const ia = orderIndex.get(a.id) ?? Number.MAX_SAFE_INTEGER
      const ib = orderIndex.get(b.id) ?? Number.MAX_SAFE_INTEGER
      return ia - ib
    })

    const foldersBySlot = new Map<number, PageTreeFolderNode<TPage>[]>()
    for (const folderNode of folderOrder) {
      const fIdx = orderIndex.get(folderNode.id)
      let slot = childPages.length
      if (fIdx !== undefined) {
        let pagesBefore = 0
        for (let i = 0; i < fIdx; i++) {
          if (childPageIds.has(clean.order[i])) pagesBefore++
        }
        slot = Math.min(pagesBefore, childPages.length)
      }
      const list = foldersBySlot.get(slot) ?? []
      list.push(folderNode)
      foldersBySlot.set(slot, list)
    }

    const result: PageTreeNode<TPage>[] = []
    for (let i = 0; i <= childPages.length; i++) {
      const slotFolders = foldersBySlot.get(i)
      if (slotFolders) result.push(...slotFolders)
      if (i < childPages.length) result.push(childPages[i])
    }
    return result
  }

  return buildChildren(null)
}

export function flattenPageTree<TPage extends { id: string }>(
  nodes: readonly PageTreeNode<TPage>[],
  expandedIds: ReadonlySet<string>,
  level = 0
): PageTreeRow<TPage>[] {
  const rows: PageTreeRow<TPage>[] = []
  for (const node of nodes) {
    if (node.kind === 'folder') {
      const hasChildren = node.children.length > 0
      rows.push({
        kind: 'folder',
        id: node.id,
        level,
        folder: node.folder,
        hasChildren
      })
      if (expandedIds.has(node.id)) {
        rows.push(...flattenPageTree(node.children, expandedIds, level + 1))
      }
    } else {
      rows.push({
        kind: 'page',
        id: node.id,
        level,
        page: node.page,
        folderId: node.folderId,
        hasChildren: false
      })
    }
  }
  return rows
}
