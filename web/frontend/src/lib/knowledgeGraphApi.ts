import { resolveMainApiOrigin } from './mainApiOrigin';

/** KG traffic must not follow model-service settings or saved model overrides. */
export function getKnowledgeGraphApiUrl(): string {
  return resolveMainApiOrigin(import.meta.env.VITE_MODEL_BASE_URL, null, import.meta.env.DEV);
}
