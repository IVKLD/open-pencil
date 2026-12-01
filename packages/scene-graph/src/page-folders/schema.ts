import * as v from 'valibot'

export const pageFolderSchema = v.object({
  id: v.pipe(v.string(), v.nonEmpty()),
  name: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(120)),
  parentId: v.nullable(v.pipe(v.string(), v.nonEmpty()))
})

/** A directory for organizing pages in the Pages panel without altering page order. */
export type PageFolder = v.InferOutput<typeof pageFolderSchema>

export const pageFoldersStateSchema = v.pipe(
  v.object({
    folders: v.array(pageFolderSchema),
    /** Maps pageId -> folderId. Pages absent from this map sit at root level. */
    pageFolderIds: v.record(v.string(), v.pipe(v.string(), v.nonEmpty())),
    /**
     * Explicit display order of folder IDs and page IDs within their container.
     * Items absent from this list follow their document order.
     */
    order: v.optional(v.array(v.string()), [])
  }),
  v.check(
    ({ folders }) => new Set(folders.map((folder) => folder.id)).size === folders.length,
    'Page folder ids must be unique'
  )
)

/** Document-level directory structure for pages, persisted on the DOCUMENT node. */
export type PageFoldersState = v.InferOutput<typeof pageFoldersStateSchema>
