import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCleanErrorMessage, isTransientError } from './geminiClient.ts';

test('isTransientError treats Deadline expired and deadline_exceeded as transient', () => {
  assert.equal(
    isTransientError(new Error('Deadline expired before operation could complete.')),
    true
  );
  assert.equal(
    isTransientError(new Error('504 DEADLINE_EXCEEDED: upstream timeout')),
    true
  );
  assert.equal(isTransientError(new Error('API_KEY_INVALID')), false);
});

test('extractCleanErrorMessage returns friendly timeout message for Deadline expired', () => {
  assert.equal(
    extractCleanErrorMessage(new Error('Deadline expired before operation could complete.')),
    'Gemini model request timed out. Please try again.'
  );
});
