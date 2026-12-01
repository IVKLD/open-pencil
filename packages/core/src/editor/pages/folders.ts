import { omit } from 'es-toolkit'

import {
  createPageFolderId,
  isPageFolderDescendant,
  readPageFolders,
  sanitizePageFolders,
  writePageFolders,
  type PageFolder,
  type PageFoldersState
} from '@open-pencil/scene-graph/page-folders'
import { OPEN_PENCIL_PLUGIN_DATA, readPluginData } from '@open-pencil/scene-graph/plugin-data'

import type { EditorContext } from '#core/editor/types'

const { pageFolders } = OPEN_PENCIL_PLUGIN_DATA

function ensureOrderIds(state: PageFoldersState, pageIds: readonly string[]): string[] {
  const existing = new Set(state.order)
  const order = [...state.order]
  for (const pageId of pageIds) {
    if (!existing.has(pageId)) {
      existing.add(pageId)
      order.push(pageId)
    }
  }
  for (const folder of state.folders) {
    if (!existing.has(folder.id)) {
      existing.add(folder.id)
      order.push(folder.id)
    }
  }
  return order
}

export function createPageFolderActions(ctx: EditorContext) {
  function getPageFolders(): PageFoldersState {
    return readPageFolders(ctx.graph)
  }

  function commitPageFolders(label: string, next: PageFoldersState): void {
    const rootId = ctx.graph.rootId
    const previous = readPluginData(ctx.graph.getNode(rootId)?.pluginData, pageFolders)
    const cleanNext = sanitizePageFolders(next)
    const write = (value: PageFoldersState | undefined) => {
      if (value) {
        writePageFolders(ctx.graph, value)
      } else {
        writePageFolders(ctx.graph, { folders: [], pageFolderIds: {}, order: [] })
      }
      ctx.requestRefresh()
    }
    write(cleanNext)
    ctx.undo.push({
      label,
      forward: () => write(cleanNext),
      inverse: () => write(previous)
    })
  }

  function addPageFolder(name?: string, parentId: string | null = null): string {
    const current = getPageFolders()
    const validParentId =
      parentId && current.folders.some((f) => f.id === parentId) ? parentId : null
    const id = createPageFolderId()
    const folderName = name?.trim() || `Folder ${current.folders.length + 1}`
    const folder: PageFolder = { id, name: folderName, parentId: validParentId }
    const pageIds = ctx.graph.getPages().map((p) => p.id)
    const order = ensureOrderIds(current, pageIds)
    order.push(id)
    commitPageFolders('Add page folder', {
      ...current,
      folders: [...current.folders, folder],
      order
    })
    return id
  }

  function renamePageFolder(folderId: string, name: string): void {
    const trimmed = name.trim()
    if (!trimmed) return
    const current = getPageFolders()
    const target = current.folders.find((f) => f.id === folderId)
    if (!target || target.name === trimmed) return
    commitPageFolders('Rename page folder', {
      ...current,
      folders: current.folders.map((f) => (f.id === folderId ? { ...f, name: trimmed } : f))
    })
  }

  function deletePageFolder(folderId: string): void {
    const current = getPageFolders()
    const target = current.folders.find((f) => f.id === folderId)
    if (!target) return
    const fallbackParentId = target.parentId ?? null
    const nextFolders = current.folders
      .filter((f) => f.id !== folderId)
      .map((f) => (f.parentId === folderId ? { ...f, parentId: fallbackParentId } : f))
    const nextPageFolderIds: Record<string, string> = {}
    for (const [pageId, assignedId] of Object.entries(current.pageFolderIds)) {
      if (assignedId === folderId) {
        if (fallbackParentId) nextPageFolderIds[pageId] = fallbackParentId
      } else {
        nextPageFolderIds[pageId] = assignedId
      }
    }
    const nextOrder = current.order.filter((id) => id !== folderId)
    commitPageFolders('Delete page folder', {
      folders: nextFolders,
      pageFolderIds: nextPageFolderIds,
      order: nextOrder
    })
  }

  function movePageToFolder(
    pageId: string,
    folderId: string | null,
    position?: { beforeId?: string | null; afterId?: string | null }
  ): void {
    const current = getPageFolders()
    const validFolderId =
      folderId && current.folders.some((f) => f.id === folderId) ? folderId : null
    const nextPageFolderIds = validFolderId
      ? { ...current.pageFolderIds, [pageId]: validFolderId }
      : omit(current.pageFolderIds, [pageId])

    let nextOrder = current.order
    if (position?.beforeId || position?.afterId) {
      const pageIds = ctx.graph.getPages().map((p) => p.id)
      nextOrder = ensureOrderIds(current, pageIds).filter((id) => id !== pageId)
      const anchorId = position.beforeId ?? position.afterId
      const anchorIdx = anchorId ? nextOrder.indexOf(anchorId) : -1
      if (anchorIdx !== -1) {
        const insertAt = position.beforeId ? anchorIdx : anchorIdx + 1
        nextOrder.splice(insertAt, 0, pageId)
      } else {
        nextOrder.push(pageId)
      }
    }

    commitPageFolders('Move page to folder', {
      ...current,
      pageFolderIds: nextPageFolderIds,
      order: nextOrder
    })
  }

  function movePageFolder(
    folderId: string,
    options: { parentId?: string | null; beforeId?: string | null; afterId?: string | null }
  ): void {
    const current = getPageFolders()
    const target = current.folders.find((f) => f.id === folderId)
    if (!target) return

    let nextParentId = target.parentId
    if (options.parentId !== undefined) {
      const candidate = options.parentId
      if (candidate === null) {
        nextParentId = null
      } else if (
        current.folders.some((f) => f.id === candidate) &&
        !isPageFolderDescendant(current.folders, folderId, candidate)
      ) {
        nextParentId = candidate
      }
    }

    const pageIds = ctx.graph.getPages().map((p) => p.id)
    const nextOrder = ensureOrderIds(current, pageIds).filter((id) => id !== folderId)
    const anchorId = options.beforeId ?? options.afterId
    const anchorIdx = anchorId ? nextOrder.indexOf(anchorId) : -1
    if (anchorIdx !== -1) {
      const insertAt = options.beforeId ? anchorIdx : anchorIdx + 1
      nextOrder.splice(insertAt, 0, folderId)
    } else {
      nextOrder.push(folderId)
    }

    commitPageFolders('Move page folder', {
      ...current,
      folders: current.folders.map((f) =>
        f.id === folderId ? { ...f, parentId: nextParentId } : f
      ),
      order: nextOrder
    })
  }

  return {
    getPageFolders,
    addPageFolder,
    renamePageFolder,
    deletePageFolder,
    movePageToFolder,
    movePageFolder
  }
}
