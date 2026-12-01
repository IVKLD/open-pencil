<script setup lang="ts">
import { computed, ref } from 'vue'

import { buildPageTree, flattenPageTree } from '@open-pencil/scene-graph/page-folders'

import { isPageDivider, PAGE_DIVIDER_PATTERN } from '#vue/primitives/PageList/divider'
import { usePageList } from '#vue/primitives/PageList/usePageList'

const { dividerPattern: customDividerPattern } = defineProps<{
  dividerPattern?: RegExp
}>()

const emit = defineEmits<{
  add: []
  switch: [pageId: string]
  rename: [pageId: string, name: string]
  delete: [pageId: string]
  move: [pageId: string, index: number]
  addFolder: [folderId: string]
  renameFolder: [folderId: string, name: string]
  deleteFolder: [folderId: string]
  movePageToFolder: [pageId: string, folderId: string | null]
  moveFolder: [
    folderId: string,
    options: { parentId?: string | null; beforeId?: string | null; afterId?: string | null }
  ]
}>()

const {
  pages,
  pageFolders,
  currentPageId,
  switchPage,
  addPage,
  renamePage,
  deletePage,
  movePage,
  addFolder,
  renameFolder,
  deleteFolder,
  movePageToFolder,
  moveFolder
} = usePageList()

const expandedFolderIds = ref<string[]>([])
const expandedSet = computed(() => new Set(expandedFolderIds.value))

const tree = computed(() => buildPageTree(pages.value, pageFolders.value))
const rows = computed(() => flattenPageTree(tree.value, expandedSet.value))

const dividerPattern = computed(() => customDividerPattern ?? PAGE_DIVIDER_PATTERN)

function isDivider(page: { name: string; childIds: string[] }) {
  return isPageDivider(page, dividerPattern.value)
}

function isFolderExpanded(folderId: string): boolean {
  return expandedSet.value.has(folderId)
}

function expandFolder(folderId: string) {
  if (!expandedSet.value.has(folderId)) {
    expandedFolderIds.value = [...expandedFolderIds.value, folderId]
  }
}

function toggleFolder(folderId: string) {
  if (expandedSet.value.has(folderId)) {
    expandedFolderIds.value = expandedFolderIds.value.filter((id) => id !== folderId)
  } else {
    expandedFolderIds.value = [...expandedFolderIds.value, folderId]
  }
}

function handleAdd(name?: string, folderId?: string | null) {
  addPage(name, folderId)
  if (folderId) expandFolder(folderId)
  emit('add')
}

function handleSwitch(pageId: string) {
  switchPage(pageId)
  emit('switch', pageId)
}

function handleRename(pageId: string, name: string) {
  renamePage(pageId, name)
  emit('rename', pageId, name)
}

function handleDelete(pageId: string) {
  deletePage(pageId)
  emit('delete', pageId)
}

function handleMove(pageId: string, index: number) {
  movePage(pageId, index)
  emit('move', pageId, index)
}

function handleAddFolder(name?: string, parentId?: string | null): string {
  const id = addFolder(name, parentId)
  if (parentId) expandFolder(parentId)
  expandFolder(id)
  emit('addFolder', id)
  return id
}

function handleRenameFolder(folderId: string, name: string) {
  renameFolder(folderId, name)
  emit('renameFolder', folderId, name)
}

function handleDeleteFolder(folderId: string) {
  deleteFolder(folderId)
  expandedFolderIds.value = expandedFolderIds.value.filter((id) => id !== folderId)
  emit('deleteFolder', folderId)
}

function handleMovePageToFolder(
  pageId: string,
  folderId: string | null,
  position?: { beforeId?: string | null; afterId?: string | null }
) {
  movePageToFolder(pageId, folderId, position)
  if (folderId) expandFolder(folderId)
  emit('movePageToFolder', pageId, folderId)
}

function handleMoveFolder(
  folderId: string,
  options: { parentId?: string | null; beforeId?: string | null; afterId?: string | null }
) {
  moveFolder(folderId, options)
  if (options.parentId) expandFolder(options.parentId)
  emit('moveFolder', folderId, options)
}

const actions = {
  add: handleAdd,
  switch: handleSwitch,
  rename: handleRename,
  delete: handleDelete,
  move: handleMove,
  addFolder: handleAddFolder,
  renameFolder: handleRenameFolder,
  deleteFolder: handleDeleteFolder,
  movePageToFolder: handleMovePageToFolder,
  moveFolder: handleMoveFolder,
  toggleFolder,
  expandFolder
}
</script>

<template>
  <slot
    :pages="pages"
    :page-folders="pageFolders"
    :rows="rows"
    :current-page-id="currentPageId"
    :is-divider="isDivider"
    :is-folder-expanded="isFolderExpanded"
    :actions="actions"
  />
</template>
