import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import SwaggerParser from '@apidevtools/swagger-parser';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';

const contract = JSON.parse(await readFile(new URL('../../be/contracts/identity.openapi.json', import.meta.url), 'utf8'));
const messages = JSON.parse(await readFile(new URL('../src/app/messages.json', import.meta.url), 'utf8'));
const administration = JSON.parse(await readFile(new URL('../src/app/administration-messages.json', import.meta.url), 'utf8'));

test('identity contract validates principal-safe profiles, same-origin writes and stable denial codes', async () => {
  const api = await SwaggerParser.validate(structuredClone(contract));
  const validator = new Ajv({ allErrors: true });
  addFormats(validator);
  const operations = Object.values(api.paths).flatMap(path => Object.entries(path));
  for (const [method, operation] of operations) {
    if (method !== 'get') {
      const origin = operation.parameters.find(parameter => parameter.name === 'Origin');
      assert.equal(origin?.required, true);
    }
    const content = operation.requestBody?.content['application/json'];
    if (content) assert.ok(validator.compile(content.schema)(content.example));
    for (const response of Object.values(operation.responses)) {
      assert.equal(response.headers['X-Request-ID'].schema.format, 'uuid');
      assert.deepEqual(response.headers['Cache-Control'].schema.enum, ['no-store']);
      const output = response.content?.['application/json'];
      if (output) {
        const validate = validator.compile(output.schema);
        assert.ok(validate(output.example), validator.errorsText(validate.errors));
      }
    }
  }

  const profileSchema = api.components.schemas.Profile;
  const me = api.paths['/me'];
  const profile = me.get.responses[200].content['application/json'].example;
  assert.equal(profile.phone_number, '0710000000');
  assert.equal(me.get.responses[401].content['application/json'].example.code, 'authentication_required');
  assert.equal(api.components.securitySchemes.SessionCookie.in, 'cookie');
  const validProfile = validator.compile(profileSchema);
  for (const hidden of ['password_hash', 'session_token', 'session_token_hash']) {
    assert.equal(validProfile({ ...profile, [hidden]: 'example' }), false);
  }
  const patch = validator.compile(api.components.schemas.ProfilePatch);
  assert.equal(patch({ preferred_language: 'fr' }), false);
  assert.equal(patch({ admin_id: profile.admin_id }), false);
  assert.equal(patch({ account_status: 'locked' }), false);
  assert.equal(patch({ phone_number: null }), false);
});

test('the three locale dictionaries cover the same labels and every identity error', () => {
  assert.deepEqual(Object.keys(messages).sort(), ['en', 'si', 'ta']);
  const english = Object.keys(messages.en).sort();
  for (const [language, dictionary] of Object.entries(messages)) {
    assert.deepEqual(Object.keys(dictionary).sort(), english);
    for (const value of Object.values(dictionary)) assert.ok(value.trim());
    for (const code of contract.components.schemas.Error.properties.code.enum) {
      assert.ok(dictionary[code] || administration[language][code], `Missing translation for ${code}`);
    }
  }
});
