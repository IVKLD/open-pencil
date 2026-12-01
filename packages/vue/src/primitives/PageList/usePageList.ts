import { computed } from 'vue'

import { useEditor } from '#vue/editor/context'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

/**
 * Returns reactive page state, folder structure, and page-management actions.
 *
 * Use this composable to build page switchers, page lists, or navigation
 * panels without manually reading the graph in each component.
 */
export function usePageList() {
  const editor = useEditor()

  const pages = useSceneComputed(() => editor.graph.getPages())
  const pageFolders = useSceneComputed(() => editor.getPageFolders())
  const currentPageId = computed(() => editor.state.currentPageId)

  return {
    editor,
    pages,
    pageFolders,
    currentPageId,
    switchPage: editor.switchPage,
    addPage: editor.addPage,
    deletePage: editor.deletePage,
    movePage: editor.movePage,
    renamePage: editor.renamePage,
    addFolder: editor.addPageFolder,
    renameFolder: editor.renamePageFolder,
    deleteFolder: editor.deletePageFolder,
    movePageToFolder: editor.movePageToFolder,
    moveFolder: editor.movePageFolder
  }
}
