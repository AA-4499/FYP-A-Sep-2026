/**
 * Legacy import compatibility shim.
 * The Doctor Knowledge Graph was decoupled into:
 * - ClinicalOntologyView (global sidebar ontology + literature + governed proposals)
 * - PatientKnowledgeGraphPanel (patient-scoped evidence graph + analysis inside PatientRightSidebar)
 */
export { ClinicalOntologyView, ClinicalOntologyView as KnowledgeGraphView, default } from "./ClinicalOntologyView";
