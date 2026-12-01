import { useStorage } from '@vueuse/core'
import * as v from 'valibot'

import type { Editor } from '@open-pencil/core'
import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  readPageFolders,
  writePageFolders,
  type PageFoldersState
} from '@open-pencil/scene-graph/page-folders'

const STORAGE_KEY = 'open-pencil:page-folders'
const PAGE_ORDER_PREFIX = 'page:'

const clientPageFolderSchema = v.object({
  id: v.pipe(v.string(), v.nonEmpty()),
  name: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(120)),
  parentId: v.nullable(v.pipe(v.string(), v.nonEmpty()))
})

const clientPageFoldersSchema = v.object({
  folders: v.array(clientPageFolderSchema),
  pageFolderByName: v.record(v.string(), v.pipe(v.string(), v.nonEmpty())),
  order: v.array(v.string())
})

type ClientPageFolders = v.InferOutput<typeof clientPageFoldersSchema>

const EMPTY_CLIENT_FOLDERS: ClientPageFolders = {
  folders: [],
  pageFolderByName: {},
  order: []
}

const storedClientFolders = useStorage<string>(STORAGE_KEY, '')

function readStorage(): ClientPageFolders | null {
  const raw = storedClientFolders.value
  if (!raw) return null
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), clientPageFoldersSchema), raw)
  return parsed.success ? parsed.output : null
}

function writeStorage(payload: ClientPageFolders): void {
  const isEmpty =
    payload.folders.length === 0 &&
    Object.keys(payload.pageFolderByName).length === 0 &&
    payload.order.length === 0
  storedClientFolders.value = isEmpty ? '' : JSON.stringify(payload)
}

/**
 * Persists the document's page folder structure in client storage keyed by page name,
 * so server pulls that regenerate SceneGraph page IDs preserve client-side directories.
 */
export function saveClientPageFolders(graph: SceneGraph): void {
  const state = readPageFolders(graph)
  const pageNameById = new Map(graph.getPages().map((page) => [page.id, page.name]))
  const pageFolderByName: Record<string, string> = {}
  for (const [pageId, folderId] of Object.entries(state.pageFolderIds)) {
    const name = pageNameById.get(pageId)
    if (name) pageFolderByName[name] = folderId
  }
  const order = state.order.map((id) => {
    const name = pageNameById.get(id)
    return name ? `${PAGE_ORDER_PREFIX}${name}` : id
  })
  writeStorage(
    state.folders.length === 0 && order.length === 0
      ? EMPTY_CLIENT_FOLDERS
      : { folders: state.folders, pageFolderByName, order }
  )
}

/**
 * Restores client-side page folders onto `graph` when `graph` has no folders of its own
 * (e.g. after importing a project from the server).
 */
export function restoreClientPageFolders(graph: SceneGraph): boolean {
  const existing = readPageFolders(graph)
  if (existing.folders.length > 0 || Object.keys(existing.pageFolderIds).length > 0) {
    return false
  }
  const stored = readStorage()
  if (!stored || stored.folders.length === 0) return false

  const pageIdByName = new Map(graph.getPages().map((page) => [page.name, page.id]))
  const pageFolderIds: Record<string, string> = {}
  for (const [name, folderId] of Object.entries(stored.pageFolderByName)) {
    const pageId = pageIdByName.get(name)
    if (pageId) pageFolderIds[pageId] = folderId
  }
  const order: string[] = []
  for (const entry of stored.order) {
    if (entry.startsWith(PAGE_ORDER_PREFIX)) {
      const pageId = pageIdByName.get(entry.slice(PAGE_ORDER_PREFIX.length))
      if (pageId) order.push(pageId)
    } else {
      order.push(entry)
    }
  }

  const restored: PageFoldersState = {
    folders: stored.folders,
    pageFolderIds,
    order
  }
  writePageFolders(graph, restored)
  return true
}

/** Keeps client-side page folders restored across initial load and `graph:replaced`. */
export function bindClientPageFolders(editor: Editor): () => void {
  const sync = () => {
    if (restoreClientPageFolders(editor.graph)) {
      editor.requestRefresh()
    }
  }
  sync()
  return editor.onEditorEvent('graph:replaced', sync)
}
