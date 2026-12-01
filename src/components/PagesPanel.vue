<script setup lang="ts">
import { templateRef } from '@vueuse/core'
import { ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuTrigger } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, nextTick, ref, type ComponentPublicInstance } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  isPageFolderDescendant,
  type PageFolder,
  type PageFoldersState,
  type PageTreeRow
} from '@open-pencil/scene-graph/page-folders'
import { useInlineRename } from '@open-pencil/vue/editor/inline-rename'
import { useI18n } from '@open-pencil/vue/i18n'
import { PageListRoot } from '@open-pencil/vue/primitives/PageList'
import { useFlatReorderDrag } from '@open-pencil/vue/shared/drag'

import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { saveClientPageFolders } from '@/app/editor/pages/folders'
import { presenceByPage } from '@/app/presence/registry'
import { appPreferences } from '@/app/settings/preferences/store'
import PageIssueBadge from '@/components/design-check/PageIssueBadge.vue'
import PagePresenceHover from '@/components/presence/PagePresenceHover.vue'
import PresenceMarkers from '@/components/presence/PresenceMarkers.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppContextMenuRoot from '@/components/ui/menu/AppContextMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import pageListTheme from '@/theme/page-list'

type PageItem = Pick<SceneNode, 'id' | 'name' | 'childIds'>
type RowItem = PageTreeRow<PageItem>

interface PanelActions {
  add: (name?: string, folderId?: string | null) => void
  rename: (pageId: string, name: string) => void
  delete: (pageId: string) => void
  move: (pageId: string, index: number) => void
  addFolder: (name?: string, parentId?: string | null) => string
  renameFolder: (folderId: string, name: string) => void
  deleteFolder: (folderId: string) => void
  movePageToFolder: (
    pageId: string,
    folderId: string | null,
    position?: { beforeId?: string | null; afterId?: string | null }
  ) => void
  moveFolder: (
    folderId: string,
    options: { parentId?: string | null; beforeId?: string | null; afterId?: string | null }
  ) => void
}

const scrollViewport = templateRef<HTMLElement>('scrollViewport')
const renameTargetKind = ref<'page' | 'folder'>('page')
const panelActions = ref<PanelActions | null>(null)
const rename = useInlineRename((id, name) => {
  if (renameTargetKind.value === 'folder') {
    panelActions.value?.renameFolder(id, name)
  } else {
    panelActions.value?.rename(id, name)
  }
})

const { panels, pages: pageMessages } = useI18n()
const menuCls = useMenuUI({
  content: 'min-w-36',
  item: 'justify-start gap-2'
})
const pageListStyles = tv(pageListTheme)
const baseStyles = pageListStyles()

const storeRef = useActiveEditorStoreRef()
/** Who works on each page: people in the room and active agents. */
const pagePresence = computed(() =>
  storeRef.value ? presenceByPage(storeRef.value) : new Map<string, never[]>()
)

/** Errors and warnings per page, following the View → Design issues toggle like the markers. */
function pageIssues(pageId: string) {
  if (!appPreferences.value.designCheck.showOnCanvas) return null
  return storeRef.value?.designCheck.pages.counts.value.get(pageId) ?? null
}

const currentPages = ref<readonly PageItem[]>([])
const currentRows = ref<readonly RowItem[]>([])
const currentPageFolders = ref<PageFoldersState>({
  folders: [],
  pageFolderIds: {},
  order: []
})

const pageReorder = useFlatReorderDrag<RowItem>({
  items: () => currentRows.value,
  operations: (sourceId, targetId) => {
    const sourceRow = currentRows.value.find((r) => r.id === sourceId)
    const targetRow = currentRows.value.find((r) => r.id === targetId)
    if (targetRow?.kind === 'folder') {
      const canCombine =
        sourceRow?.kind === 'page' ||
        (sourceRow?.kind === 'folder' &&
          !isPageFolderDescendant(currentPageFolders.value.folders, sourceId, targetId))
      return { 'reorder-before': true, 'reorder-after': true, combine: canCombine }
    }
    return { 'reorder-before': true, 'reorder-after': true }
  },
  onCombine: (sourceId, targetId) => {
    const sourceRow = currentRows.value.find((r) => r.id === sourceId)
    const targetRow = currentRows.value.find((r) => r.id === targetId)
    if (!sourceRow || targetRow?.kind !== 'folder') return
    if (sourceRow.kind === 'page') {
      panelActions.value?.movePageToFolder(sourceId, targetId)
    } else {
      panelActions.value?.moveFolder(sourceId, { parentId: targetId })
    }
  },
  onMove: (sourceId, targetIndex) => {
    const startIndex = currentRows.value.findIndex((r) => r.id === sourceId)
    const sourceRow = currentRows.value[startIndex]
    const anchorRow = currentRows.value[targetIndex]
    if (!sourceRow || !anchorRow || startIndex === -1) return

    const edge = targetIndex > startIndex ? 'after' : 'before'
    const targetParentId =
      anchorRow.kind === 'folder'
        ? (anchorRow.folder?.parentId ?? null)
        : (anchorRow.folderId ?? null)
    const position =
      edge === 'before'
        ? { beforeId: anchorRow.id, afterId: undefined }
        : { beforeId: undefined, afterId: anchorRow.id }

    if (sourceRow.kind === 'folder') {
      panelActions.value?.moveFolder(sourceId, {
        parentId: targetParentId,
        ...position
      })
      return
    }

    panelActions.value?.movePageToFolder(sourceId, targetParentId, position)

    if (anchorRow.kind === 'page') {
      const pageStart = currentPages.value.findIndex((p) => p.id === sourceId)
      const pageTarget = currentPages.value.findIndex((p) => p.id === anchorRow.id)
      if (pageStart !== -1 && pageTarget !== -1) {
        const dest = computePageDestIndex(pageStart, pageTarget, edge)
        panelActions.value?.move(sourceId, dest)
      }
    }
  }
})

function computePageDestIndex(
  pageStart: number,
  pageTarget: number,
  edge: 'before' | 'after'
): number {
  if (edge === 'after') {
    return pageStart < pageTarget ? pageTarget : pageTarget + 1
  }
  return pageStart < pageTarget ? pageTarget - 1 : pageTarget
}

function setRenameInputRef(value: Element | ComponentPublicInstance | null) {
  if (value instanceof HTMLInputElement) {
    void rename.focusInput(value)
  }
}

function startPageRename(pg: PageItem, actions: PanelActions) {
  panelActions.value = actions
  renameTargetKind.value = 'page'
  rename.start(pg.id, pg.name)
}

function startFolderRename(folder: PageFolder, actions: PanelActions) {
  panelActions.value = actions
  renameTargetKind.value = 'folder'
  rename.start(folder.id, folder.name)
}

async function createFolder(actions: PanelActions, parentId?: string | null) {
  const id = actions.addFolder(undefined, parentId)
  await nextTick()
  const rowEl = scrollViewport.value?.querySelector<HTMLElement>(
    `[data-folder-id="${CSS.escape(id)}"]`
  )
  rowEl?.scrollIntoView({ block: 'nearest' })
  rowEl?.querySelector<HTMLButtonElement>('[data-test-id="pages-folder"]')?.focus()
}

function rowDropPosition(row: RowItem): 'before' | 'after' | 'inside' | undefined {
  if (pageReorder.instructionTargetId.value !== row.id) return undefined
  const op = pageReorder.instruction.value?.operation
  if (op === 'reorder-before') return 'before'
  if (op === 'reorder-after') return 'after'
  if (op === 'combine') return 'inside'
  return undefined
}

function rowStyles(row: RowItem, currentPageId: string) {
  return pageListStyles({
    active: row.kind === 'page' && row.id === currentPageId,
    dragging: pageReorder.draggingId.value === row.id,
    dropPosition: rowDropPosition(row)
  })
}

function rowIndentStyle(level: number) {
  return level > 0 ? { paddingLeft: `${0.5 + level * 0.75}rem` } : undefined
}

function syncClientFolders() {
  if (storeRef.value) {
    saveClientPageFolders(storeRef.value.graph)
  }
}

function setupRowRef(
  value: Element | ComponentPublicInstance | null,
  row: RowItem,
  pages: readonly PageItem[],
  rows: readonly RowItem[],
  pageFolders: PageFoldersState,
  actions: PanelActions
) {
  currentPages.value = pages
  currentRows.value = rows
  currentPageFolders.value = pageFolders
  panelActions.value = actions
  pageReorder.setupItem(value instanceof HTMLElement ? value : null, () => ({ id: row.id }))
}
</script>

<template>
  <PageListRoot
    v-slot="{ pages, pageFolders, rows, currentPageId, isDivider, isFolderExpanded, actions }"
    @add="syncClientFolders"
    @rename="syncClientFolders"
    @delete="syncClientFolders"
    @add-folder="syncClientFolders"
    @rename-folder="syncClientFolders"
    @delete-folder="syncClientFolders"
    @move-page-to-folder="syncClientFolders"
    @move-folder="syncClientFolders"
  >
    <div data-test-id="pages-panel" :class="baseStyles.panel()">
      <div :class="baseStyles.header()">
        <span data-test-id="pages-header" :class="baseStyles.title()">{{ panels.pages }}</span>
        <div :class="baseStyles.headerActions()">
          <IconButton
            :label="pageMessages.newFolder"
            data-test-id="pages-add-folder"
            @click="createFolder(actions)"
          >
            <icon-lucide-folder-plus class="size-3.5" />
          </IconButton>
          <IconButton :label="panels.addPage" data-test-id="pages-add" @click="actions.add()">
            <icon-lucide-plus class="size-3.5" />
          </IconButton>
        </div>
      </div>
      <div :class="baseStyles.body()">
        <div ref="scrollViewport" data-test-id="pages-scroll" :class="baseStyles.viewport()">
          <AppContextMenuRoot v-for="row in rows" :key="row.id" :modal="false">
            <ContextMenuTrigger as-child>
              <div
                data-test-id="pages-row"
                :ref="
                  (value) =>
                    setupRowRef(
                      rename.editingId.value === row.id ? null : value,
                      row,
                      pages,
                      rows,
                      pageFolders,
                      actions
                    )
                "
                :class="rowStyles(row, currentPageId).row()"
                :data-page-id="row.kind === 'page' ? row.id : undefined"
                :data-folder-id="row.kind === 'folder' ? row.id : undefined"
                :data-active="(row.kind === 'page' && row.id === currentPageId) || undefined"
                :data-dragging="pageReorder.draggingId.value === row.id || undefined"
                :data-drop-position="rowDropPosition(row)"
              >
                <div
                  v-if="rowDropPosition(row) === 'before'"
                  data-test-id="pages-drop-indicator"
                  :class="rowStyles(row, currentPageId).dropIndicator()"
                />
                <div
                  v-if="rename.editingId.value === row.id"
                  :class="rowStyles(row, currentPageId).renameRow()"
                  :style="rowIndentStyle(row.level)"
                >
                  <icon-lucide-folder
                    v-if="row.kind === 'folder'"
                    :class="rowStyles(row, currentPageId).icon()"
                  />
                  <icon-lucide-file v-else :class="rowStyles(row, currentPageId).icon()" />
                  <input
                    :ref="setRenameInputRef"
                    data-test-id="pages-item-input"
                    :aria-label="
                      row.kind === 'folder'
                        ? pageMessages.folderNameLabel
                        : pageMessages.pageNameLabel
                    "
                    :class="rowStyles(row, currentPageId).renameInput()"
                    :value="row.kind === 'folder' ? row.folder?.name : row.page?.name"
                    @pointerdown.stop
                    @mousedown.stop
                    @dragstart.prevent.stop
                    @blur="rename.commit(row.id, $event)"
                    @keydown.stop="rename.onKeydown"
                  />
                </div>
                <button
                  v-else-if="row.kind === 'folder' && row.folder"
                  data-test-id="pages-folder"
                  :class="rowStyles(row, currentPageId).folder()"
                  :style="rowIndentStyle(row.level)"
                  :aria-expanded="isFolderExpanded(row.id)"
                  @click="actions.toggleFolder(row.id)"
                  @dblclick="startFolderRename(row.folder, actions)"
                >
                  <icon-lucide-chevron-down
                    v-if="isFolderExpanded(row.id)"
                    :class="rowStyles(row, currentPageId).chevron()"
                  />
                  <icon-lucide-chevron-right
                    v-else
                    :class="rowStyles(row, currentPageId).chevron()"
                  />
                  <icon-lucide-folder-open
                    v-if="isFolderExpanded(row.id)"
                    :class="rowStyles(row, currentPageId).icon()"
                  />
                  <icon-lucide-folder v-else :class="rowStyles(row, currentPageId).icon()" />
                  <span :class="rowStyles(row, currentPageId).label()">{{ row.folder.name }}</span>
                </button>
                <div
                  v-else-if="row.page && isDivider(row.page)"
                  data-test-id="pages-divider"
                  :class="rowStyles(row, currentPageId).divider()"
                  :style="rowIndentStyle(row.level)"
                  @dblclick="startPageRename(row.page, actions)"
                >
                  <div :class="rowStyles(row, currentPageId).dividerLine()" />
                </div>
                <PagePresenceHover v-else-if="row.page" :page-id="row.page.id">
                  <button
                    data-test-id="pages-item"
                    :class="rowStyles(row, currentPageId).item()"
                    :style="rowIndentStyle(row.level)"
                    @click="actions.switch(row.page.id)"
                    @dblclick="startPageRename(row.page, actions)"
                  >
                    <icon-lucide-file :class="rowStyles(row, currentPageId).icon()" />
                    <span :class="rowStyles(row, currentPageId).label()">{{ row.page.name }}</span>
                    <span :class="rowStyles(row, currentPageId).trailing()">
                      <PresenceMarkers :entries="pagePresence.get(row.page.id) ?? []" />
                      <PageIssueBadge :counts="pageIssues(row.page.id)" />
                    </span>
                  </button>
                </PagePresenceHover>
                <div
                  v-if="rowDropPosition(row) === 'after'"
                  data-test-id="pages-drop-indicator"
                  :class="rowStyles(row, currentPageId).dropIndicator()"
                />
              </div>
            </ContextMenuTrigger>
            <ContextMenuPortal>
              <ContextMenuContent
                :class="menuCls.content"
                :side-offset="2"
                align="start"
                @close-auto-focus="(e) => rename.editingId.value && e.preventDefault()"
              >
                <MenuScrollArea>
                  <template v-if="row.kind === 'folder' && row.folder">
                    <ContextMenuItem
                      data-test-id="pages-context-add-page-in-folder"
                      :class="menuCls.item"
                      @select="actions.add(undefined, row.id)"
                    >
                      <icon-lucide-file-plus :class="menuCls.icon" />
                      <span>{{ pageMessages.addPageInFolder }}</span>
                    </ContextMenuItem>
                    <ContextMenuItem
                      data-test-id="pages-context-add-subfolder"
                      :class="menuCls.item"
                      @select="createFolder(actions, row.id)"
                    >
                      <icon-lucide-folder-plus :class="menuCls.icon" />
                      <span>{{ pageMessages.newFolder }}</span>
                    </ContextMenuItem>
                    <ContextMenuItem
                      data-test-id="pages-context-rename"
                      :class="menuCls.item"
                      @select="startFolderRename(row.folder, actions)"
                    >
                      <icon-lucide-pencil :class="menuCls.icon" />
                      <span>{{ pageMessages.rename }}</span>
                    </ContextMenuItem>
                    <ContextMenuItem
                      data-test-id="pages-context-delete"
                      :class="menuCls.item"
                      @select="actions.deleteFolder(row.id)"
                    >
                      <icon-lucide-trash-2 :class="menuCls.icon" />
                      <span>{{ pageMessages.delete }}</span>
                    </ContextMenuItem>
                  </template>
                  <template v-else-if="row.page">
                    <ContextMenuItem
                      data-test-id="pages-context-rename"
                      :class="menuCls.item"
                      @select="startPageRename(row.page, actions)"
                    >
                      <icon-lucide-pencil :class="menuCls.icon" />
                      <span>{{ pageMessages.rename }}</span>
                    </ContextMenuItem>
                    <ContextMenuItem
                      v-if="row.folderId"
                      data-test-id="pages-context-move-out"
                      :class="menuCls.item"
                      @select="actions.movePageToFolder(row.page.id, null)"
                    >
                      <icon-lucide-folder-output :class="menuCls.icon" />
                      <span>{{ pageMessages.moveOutOfFolder }}</span>
                    </ContextMenuItem>
                    <ContextMenuItem
                      data-test-id="pages-context-delete"
                      :class="menuCls.item"
                      :disabled="pages.length <= 1"
                      @select="actions.delete(row.page.id)"
                    >
                      <icon-lucide-trash-2 :class="menuCls.icon" />
                      <span>{{ pageMessages.delete }}</span>
                    </ContextMenuItem>
                  </template>
                </MenuScrollArea>
              </ContextMenuContent>
            </ContextMenuPortal>
          </AppContextMenuRoot>
        </div>
      </div>
    </div>
  </PageListRoot>
</template>
