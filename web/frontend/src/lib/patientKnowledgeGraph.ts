import type { Patient } from '../types';
import { getSupabaseClient } from './supabase';
import { getKnowledgeGraphApiUrl } from './knowledgeGraphApi';
import type { PatientKnowledgeGraph } from './patientRecommendations';

/** Load the patient's graph through the API's owner-scoped route. No CGM series is sent. */
export async function loadPatientKnowledgeGraph(patient: Patient, signal?: AbortSignal): Promise<PatientKnowledgeGraph | null> {
  if (patient.dataSource !== 'supabase' || !/type\s*2|t2dm/i.test(patient.condition ?? '')) return null;
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error || !data.session || signal?.aborted) return null;
  const response = await fetch(`${getKnowledgeGraphApiUrl()}/api/patients/${encodeURIComponent(patient.id)}/knowledge-graph`, {
    method: 'POST',
    signal,
    headers: {
      Authorization: `Bearer ${data.session.access_token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    // The backend derives clinical context from Supabase when the record exists.
    // If it does not, this condition label is displayed only as unverified fallback
    // context: the backend discards measurements and does not query Aura from it.
    body: JSON.stringify({ patient: { id: patient.id, condition: patient.condition } }),
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return null;
  const graph = await response.json() as PatientKnowledgeGraph;
  if (graph.patient_id !== patient.id || !Array.isArray(graph.elements?.nodes) || !Array.isArray(graph.elements?.edges)) return null;
  return graph;
}
