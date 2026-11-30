import { compact } from 'es-toolkit'

/** The app's release version; tests and tools that run app code without the Vite define get a placeholder. */
export const APP_VERSION =
  typeof __OPENPENCIL_APP_VERSION__ === 'string' ? __OPENPENCIL_APP_VERSION__ : '0.0.0-test'

export const GIT_SHA = typeof __OPENPENCIL_GIT_SHA__ === 'string' ? __OPENPENCIL_GIT_SHA__ : null

export const BUILD_ID = typeof __OPENPENCIL_BUILD_ID__ === 'string' ? __OPENPENCIL_BUILD_ID__ : null

const buildMeta = compact([GIT_SHA, BUILD_ID]).join(' · ')
export const BUILD_VERSION = buildMeta ? `v${APP_VERSION} (${buildMeta})` : `v${APP_VERSION}`
