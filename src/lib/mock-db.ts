/**
 * PREVIEW STUB — the real 826KB sandbox mock store is not bundled in preview
 * mode. The contract is preserved: API_BASE comes from the environment, and
 * IS_MOCK flips the whole client onto the real FastAPI backend.
 */
export const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || "";
export const IS_MOCK = API_BASE === "";
export const mockApi: Record<string, any> = {};
