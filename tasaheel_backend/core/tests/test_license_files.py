"""The summary list carries references to stored files; saving one must never replace a file."""
import json
import uuid
from io import StringIO
from unittest import SkipTest

from django.core.management import call_command
from django.db import connection
from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from core import models as m
from core import views as v
from users.models import User

IMG = 'data:image/jpeg;base64,' + 'A' * 600
PDF = 'data:application/pdf;base64,' + 'B' * 600


def setUpModule():
    host = connection.settings_dict.get('HOST') or ''
    if connection.vendor != 'sqlite' and host not in ('127.0.0.1', 'localhost'):
        raise SkipTest(f'refusing to run against non-local database host {host!r}')


class LicenseFileTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('init_core_tables', stdout=StringIO())
        cls.user = User.objects.create_user(username='files-test', password=str(uuid.uuid4()), role='Admin')

    def setUp(self):
        self.location = {'owner': 'x', 'a_images': [IMG, PDF], 'nested_images': {'doc': [IMG]}, 'b_images': []}
        self.pk = str(uuid.uuid4())
        m.PharmacyLicense.objects.create(id=self.pk, establishment_id=str(uuid.uuid4()), license_type='مخازن',
                                         location_data=json.dumps(self.location))

    def request(self, method, view, data=None, **kwargs):
        req = getattr(APIRequestFactory(), method)('/x/', data, format=None if method == 'get' else 'json')
        force_authenticate(req, user=self.user)
        return view(req, **kwargs)

    def stored(self):
        return json.loads(m.PharmacyLicense.objects.get(id=self.pk).location_data)

    def summary(self):
        res = self.request('get', v.pharmacy_license_list, {'view': 'summary'})
        return json.loads(next(r for r in res.data if r['id'] == self.pk)['location_data'])

    def save(self, location):
        return self.request('patch', v.pharmacy_license_update, {'location_data': json.dumps(location)}, pk=self.pk)

    def test_summary_has_references_and_full_list_is_unchanged(self):
        summary = self.summary()
        self.assertNotIn(';base64,', json.dumps(summary))
        self.assertEqual(len(summary['a_images']), 2)
        full = self.request('get', v.pharmacy_license_list, {})
        self.assertEqual(json.loads(full.data[0]['location_data']), self.location)

    def test_saving_a_summary_back_keeps_every_file(self):
        summary = self.summary()
        summary['owner'] = 'y'
        self.assertEqual(self.save(summary).status_code, 200)
        self.assertEqual(self.stored(), {**self.location, 'owner': 'y'})

    def test_removing_and_reordering_follows_content_not_position(self):
        summary = self.summary()
        summary['a_images'] = summary['a_images'][1:]
        self.assertEqual(self.save(summary).status_code, 200)
        self.assertEqual(self.stored()['a_images'], [PDF])

    def test_unknown_reference_is_rejected(self):
        res = self.save({'a_images': ['stored-file:' + '0' * 64]})
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.stored(), self.location)

    def test_create_refuses_references(self):
        res = self.request('post', v.pharmacy_license_create,
                           {'establishment_id': 'e', 'location_data': json.dumps(self.summary())})
        self.assertEqual(res.status_code, 400)

    def test_old_clients_can_still_delete_files(self):
        self.assertEqual(self.save({**self.location, 'a_images': []}).status_code, 200)
        self.assertEqual(self.stored()['a_images'], [])
