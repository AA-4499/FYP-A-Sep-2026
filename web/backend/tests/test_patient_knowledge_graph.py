"""Patient-condition KG normalization, database isolation and API access checks."""
import os
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import jwt

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'web/backend'))
import app as dashboard
from services import knowledge_graph_service as kg

SECRET = 'patient-kg-test-secret-at-least-32-characters'


def headers(patient_id=None):
    metadata = {'role': 'patient', 'patient_id': patient_id} if patient_id else {'role': 'doctor'}
    token = jwt.encode({'sub': 'kg-test-user', 'exp': time.time() + 600, 'aud': 'authenticated',
                        'role': 'authenticated', 'app_metadata': metadata}, SECRET, algorithm='HS256')
    return {'Authorization': f'Bearer {token}'}


class PatientConditionServiceTests(unittest.TestCase):
    def test_normalizes_conditions_and_excludes_unrecorded_biomarkers(self):
        conditions = kg.extract_patient_conditions({'Type of Diabetes': 'T2DM',
            'Comorbidities': 'hypertension; Hypertension', 'Diabetic Microvascular Complications': 'nephropathy',
            'Hypoglycemia (yes/no)': 'yes', 'age': 57, 'hba1c': 8.1, 'medications': ['Drug A']})
        self.assertEqual({'Type 2 Diabetes', 'Hypertension', 'Diabetic Nephropathy', 'Hypoglycemia'},
                         {condition['name'] for condition in conditions})
        self.assertEqual(4, len(conditions))

    def test_empty_and_negative_fields_do_not_invent_conditions(self):
        self.assertEqual([], kg.extract_patient_conditions({'Comorbidities': '/',
            'Type of Diabetes': None, 'Hypoglycemia (yes/no)': 'no', 'hypertension': False}))

    def test_missing_patient_and_mismatched_fallback_never_query_graph_source(self):
        with patch.object(kg, 'get_patient', return_value=None), \
             patch('services.clinical_knowledge_graph_service.get_clinical_knowledge_graph') as clinical_graph:
            with self.assertRaises(kg.PatientNotFoundError):
                kg.get_patient_knowledge_graph('record-a')
            with self.assertRaises(kg.PatientNotFoundError):
                kg.get_patient_knowledge_graph('record-a', {'id': 'record-b', 'condition': 'T2DM'})
            with self.assertRaises(kg.PatientNotFoundError):
                kg.get_patient_knowledge_graph('record-a', {'condition': 'T2DM'})
            clinical_graph.assert_not_called()

    def test_authoritative_patient_takes_priority_over_browser_fallback(self):
        concepts = {
            'nodes': [
                {'id': 'concept-t2dm', 'name': 'Type 2 Diabetes', 'category': 'Disease',
                 'description': 'T2D', 'sourceRefs': ['[17]'], 'scope': 'Type 2 Diabetes',
                 'schemaVersion': 't2dm-medical-kg-v1'},
                {'id': 'concept-diabetes', 'name': 'Diabetes', 'category': 'Disease',
                 'description': 'Parent concept', 'sourceRefs': ['[17]'], 'scope': 'Type 2 Diabetes',
                 'schemaVersion': 't2dm-medical-kg-v1'},
            ],
            'edges': [{
                'id': 'concept-edge-1', 'source': 'concept-t2dm', 'target': 'concept-diabetes',
                'predicate': 'IS_A', 'label': 'is a', 'sourceRefs': ['[17]'],
                'evidenceNote': 'Candidate edge', 'evidenceStatus': 'candidate_for_review',
            }],
        }
        with patch.object(kg, 'get_patient', return_value={'condition': 'T2DM'}), \
             patch('services.clinical_knowledge_graph_service.get_clinical_knowledge_graph', return_value=concepts):
            graph = kg.get_patient_knowledge_graph('record-a', {'id': 'record-a', 'condition': 'T1DM'})
        self.assertEqual('Type 2 Diabetes', graph['elements']['nodes'][1]['data']['label'])
        self.assertEqual(1, graph['stats']['condition_count'])
        self.assertEqual(1, graph['stats']['matched_concept_count'])
        self.assertIn('not persisted to Aura', graph['stats']['graph_scope'])
        self.assertTrue(any(edge['data'].get('evidenceStatus') == 'candidate_for_review'
                            for edge in graph['elements']['edges']))

    def test_supabase_read_failure_does_not_fall_back_to_browser_payload(self):
        fallback = {'id': 'record-a', 'condition': 'T2DM'}
        with patch.object(
            kg, 'get_patient',
            side_effect=dashboard.SupabaseStorageError('Clinical records unavailable'),
        ), patch(
            'services.clinical_knowledge_graph_service.get_clinical_knowledge_graph'
        ) as clinical_graph:
            with self.assertRaises(dashboard.SupabaseStorageError):
                kg.get_patient_knowledge_graph('record-a', patient_payload=fallback)

        clinical_graph.assert_not_called()

    def test_minimal_browser_fallback_ignores_untrusted_clinical_fields(self):
        concepts = {
            'nodes': [
                {'id': 'concept-t2dm', 'name': 'Type 2 Diabetes', 'category': 'Disease',
                 'description': 'T2D', 'sourceRefs': ['[17]'], 'scope': 'Type 2 Diabetes',
                 'schemaVersion': 't2dm-medical-kg-v1'},
                {'id': 'concept-hba1c', 'name': 'HbA1c', 'category': 'Health Indicator',
                 'description': 'Glycated haemoglobin', 'sourceRefs': ['[9]']},
                {'id': 'concept-hypertension', 'name': 'Hypertension', 'category': 'Condition',
                 'description': 'Hypertension', 'sourceRefs': ['[23]']},
            ],
            'edges': [],
        }
        browser_payload = {
            'id': 'record-a',
            'condition': 'T2DM',
            'hba1c': 18.0,
            'fasting_glucose': 38.0,
            'bmi': 79.0,
            'egfr': 2.0,
            'time_in_range_pct': 1.0,
            'Comorbidities': 'Hypertension',
            'hypertension': True,
            'Hypoglycemia (yes/no)': 'yes',
        }
        with patch.object(kg, 'get_patient', return_value=None), \
             patch('services.clinical_knowledge_graph_service.get_clinical_knowledge_graph', return_value=concepts) as clinical_graph:
            graph = kg.get_patient_knowledge_graph('record-a', patient_payload=browser_payload)

        labels = {node['data'].get('label') for node in graph['elements']['nodes']}
        condition_labels = {
            node['data'].get('label')
            for node in graph['elements']['nodes']
            if node['data'].get('kind') == 'Condition'
        }
        self.assertEqual({'Type 2 Diabetes (unverified)'}, condition_labels)
        self.assertNotIn('HbA1c', labels)
        self.assertNotIn('Hypertension', labels)
        self.assertNotIn('signals', graph, 'Browser-supplied measurements are not graph signals')
        self.assertEqual(0, graph['stats']['matched_concept_count'])
        self.assertIn('unverified', graph['stats']['graph_scope'].lower())
        fallback_conditions = [
            node['data'] for node in graph['elements']['nodes']
            if node['data'].get('kind') == 'Condition'
        ]
        self.assertEqual(1, len(fallback_conditions))
        self.assertEqual('Patient workspace fallback (unverified)', fallback_conditions[0]['source'])
        self.assertEqual('unverified_fallback', fallback_conditions[0]['evidenceStatus'])
        self.assertTrue(all(
            edge['data'].get('evidenceStatus') == 'unverified_fallback'
            for edge in graph['elements']['edges']
            if edge['data'].get('target', '').startswith('diabetes_type::')
        ))
        clinical_graph.assert_not_called()

    def test_patient_graph_composes_conditions_without_persisting_patient_nodes(self):
        patient = {'recorded_fields': {
            'Type of Diabetes': 'T2DM',
            'Comorbidities': 'Hypertension',
            'Diabetic Microvascular Complications': 'Nephropathy',
        }}
        concepts = {
            'nodes': [
                {'id': 'concept-t2dm', 'name': 'Type 2 Diabetes', 'category': 'Disease',
                 'description': 'T2D', 'sourceRefs': ['[17]'], 'scope': 'Type 2 Diabetes',
                 'schemaVersion': 't2dm-medical-kg-v1'},
                {'id': 'concept-hypertension', 'name': 'Hypertension', 'category': 'Disease',
                 'description': 'Hypertension', 'sourceRefs': ['[23]'], 'scope': 'Type 2 Diabetes',
                 'schemaVersion': 't2dm-medical-kg-v1'},
                {'id': 'concept-diabetes', 'name': 'Diabetes', 'category': 'Disease',
                 'description': 'Parent concept', 'sourceRefs': ['[17]'], 'scope': 'Type 2 Diabetes',
                 'schemaVersion': 't2dm-medical-kg-v1'},
            ],
            'edges': [{
                'id': 'concept-edge-1', 'source': 'concept-t2dm', 'target': 'concept-diabetes',
                'predicate': 'IS_A', 'label': 'is a', 'sourceRefs': ['[17]'],
                'evidenceNote': 'Candidate edge', 'evidenceStatus': 'candidate_for_review',
            }],
        }
        with patch.object(kg, 'get_patient', return_value=patient), \
             patch('services.clinical_knowledge_graph_service.get_clinical_knowledge_graph', return_value=concepts):
            graph = kg.get_patient_knowledge_graph('record-a')
        labels = {node['data'].get('label') for node in graph['elements']['nodes']}
        kinds = [node['data'].get('kind') for node in graph['elements']['nodes']]
        self.assertEqual(1, kinds.count('Patient'))
        self.assertIn('Type 2 Diabetes', labels)
        self.assertIn('Hypertension', labels)
        self.assertIn('Diabetic Nephropathy', labels)
        self.assertGreaterEqual(graph['stats']['matched_concept_count'], 2)
        self.assertFalse(hasattr(kg, '_write_and_read'))

    def test_patient_graph_surfaces_signal_matched_ontology_concepts_without_fake_conditions(self):
        patient = {
            'condition': 'T2DM',
            'hba1c': 7.8,
            'fasting_glucose': 6.9,
            'bmi': 28.4,
        }
        concepts = {
            'nodes': [
                {'id': 'concept-t2dm', 'name': 'Type 2 Diabetes', 'category': 'Disease', 'description': 'T2D', 'sourceRefs': ['[17]']},
                {'id': 'concept-hba1c', 'name': 'HbA1c', 'category': 'Health Indicator', 'description': 'Glycated Hb', 'sourceRefs': ['[9]', '[20]']},
                {'id': 'concept-gc', 'name': 'Glycaemic Control', 'category': 'Clinical Concept', 'description': 'Control', 'sourceRefs': ['[20]']},
            ],
            'edges': [{
                'id': 'edge-hba1c-gc',
                'source': 'concept-hba1c',
                'target': 'concept-gc',
                'predicate': 'ASSESSES',
                'label': 'assesses',
                'sourceRefs': ['[9]', '[20]'],
                'evidenceNote': 'HbA1c assesses glycemic control.',
                'evidenceStatus': 'reviewed',
            }],
        }
        with patch.object(kg, 'get_patient', return_value=patient), \
             patch('services.clinical_knowledge_graph_service.get_clinical_knowledge_graph', return_value=concepts) as clinical_graph:
            graph = kg.get_patient_knowledge_graph('record-a')
        requested_concepts = set(clinical_graph.call_args.kwargs['concept_names'])
        self.assertEqual(
            {'Type 2 Diabetes', 'HbA1c', 'Fasting Plasma Glucose', 'BMI'},
            requested_concepts,
            'Patient Aura reads should be scoped to conditions and present numeric signals',
        )
        node_ids = {node['data'].get('id') for node in graph['elements']['nodes']}
        self.assertEqual(1, graph['stats']['condition_count'])
        self.assertIn('concept-hba1c', node_ids)
        self.assertIn('concept-gc', node_ids)
        self.assertTrue(any(
            edge['data'].get('evidenceStatus') == 'reviewed' and '[20]' in (edge['data'].get('sourceRefs') or [])
            for edge in graph['elements']['edges']
        ))


class PatientConditionApiTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {'SUPABASE_JWT_SECRET': SECRET})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.client = dashboard.app.test_client()
        self.url = '/api/patients/record-a/knowledge-graph'

    def test_requires_authentication_and_patient_access(self):
        with patch.object(dashboard, 'get_patient_knowledge_graph') as service:
            self.assertEqual(401, self.client.get(self.url).status_code)
            self.assertEqual(403, self.client.get(self.url, headers=headers('record-b')).status_code)
            service.assert_not_called()

    def test_invalid_patient_payload_returns_400(self):
        for body in ([], {'patient': []}, {'patient': 'invalid'}):
            with patch.object(dashboard, 'get_patient_knowledge_graph') as service:
                self.assertEqual(400, self.client.post(self.url, json=body, headers=headers()).status_code)
                service.assert_not_called()

    def test_missing_record_and_unavailable_neo4j_are_explicit_errors(self):
        for error, status in ((kg.PatientNotFoundError('Unknown record'), 404),
                              (kg.KnowledgeGraphUnavailableError('Patient Neo4j unavailable'), 503)):
            with patch.object(dashboard, 'get_doctor_assigned_patient_ids', return_value=['record-a']), \
                 patch.object(dashboard, 'get_patient_knowledge_graph', side_effect=error):
                response = self.client.get(self.url, headers=headers())
                self.assertEqual(status, response.status_code)
                self.assertIn('error', response.json)

    def test_unassigned_doctor_cannot_retrieve_patient_graph(self):
        url = '/api/doctor/patients/record-a/knowledge-graph'
        with patch.object(
            dashboard, 'get_doctor_assigned_patient_ids', return_value=[]
        ) as assignments, patch.object(
            dashboard, 'get_patient_knowledge_graph'
        ) as service:
            response = self.client.get(url, headers=headers())

        self.assertEqual(403, response.status_code)
        assignments.assert_called_once_with('kg-test-user', unittest.mock.ANY)
        service.assert_not_called()

    def test_doctor_graph_assignment_outage_fails_closed_before_graph_query(self):
        url = '/api/doctor/patients/record-a/knowledge-graph'
        with patch.object(
            dashboard,
            'get_doctor_assigned_patient_ids',
            side_effect=dashboard.PatientAssignmentUnavailableError('private assignment detail'),
        ), patch.object(dashboard, 'get_patient_knowledge_graph') as service:
            response = self.client.get(url, headers=headers())

        self.assertEqual(503, response.status_code)
        self.assertNotIn('private assignment detail', response.get_data(as_text=True))
        service.assert_not_called()

    def test_patient_can_request_own_graph(self):
        graph = {'patient_id': 'record-a', 'elements': {'nodes': [], 'edges': []}}
        with patch.object(dashboard, 'get_patient_knowledge_graph', return_value=graph) as service:
            response = self.client.post(self.url, json={'patient': {'id': 'record-a'}}, headers=headers('record-a'))
            self.assertEqual(200, response.status_code)
            self.assertEqual(graph, response.json)
            service.assert_called_once_with('record-a', patient_payload={'id': 'record-a'})


if __name__ == '__main__':
    unittest.main()
