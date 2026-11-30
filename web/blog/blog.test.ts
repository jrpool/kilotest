/*
  blog.test.ts
  Unit tests for web/blog/index.ts, covering the answer export.
*/

// IMPORTS

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {answer} from './index.ts';

// TESTS

test('answer returns the blog index page when no post is specified', async () => {
  const result = await answer('');
  assert.equal(result.status, 'ok');
  assert.ok(result.answerPage!.includes('Kilotest blog'));
});

test('answer returns the post page for the slug of an existing post', async () => {
  const result = await answer('welcome');
  assert.equal(result.status, 'ok');
  assert.ok(result.answerPage!.includes('Welcome to the Kilotest blog'));
  assert.ok(result.answerPage!.includes('<header>'));
});

test('answer returns an error for a well-formed slug with no post', async () => {
  const result = await answer('no-such-post');
  assert.equal(result.status, 'error');
  assert.equal(result.message, 'No such blog post');
});

test('answer returns an error for a malformed slug', async () => {
  const result = await answer('../index');
  assert.equal(result.status, 'error');
  assert.equal(result.message, 'No such blog post');
});
