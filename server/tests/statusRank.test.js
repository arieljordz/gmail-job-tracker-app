import { jest } from '@jest/globals';
import { guessSource, nextStatus } from '../src/services/applicationMatcher.js';
import { STATUS_RANK, rankOf } from '../src/services/statusRank.js';
import { isTransient, withRetry } from '../src/services/retry.js';

describe('status ranks', () => {
  it('orders the pipeline and shares the terminal rank', () => {
    expect(STATUS_RANK).toEqual({ Applied: 1, Screening: 2, Assessment: 3, Interview: 4, Offer: 5, Rejected: 6, Withdrawn: 6 });
    expect(() => rankOf('Ghosted')).toThrow();
  });
});

describe('nextStatus (forward-only)', () => {
  it.each([
    ['Applied', 'Interview', 'Interview'],
    ['Screening', 'Assessment', 'Assessment'],
    ['Offer', 'Rejected', 'Rejected'],
    ['Interview', 'Applied', 'Interview'], // never backward
    ['Offer', 'Screening', 'Offer'],
    ['Interview', 'Interview', 'Interview'],
    ['Rejected', 'Withdrawn', 'Rejected'], // equal terminal ranks: first one wins
    ['Withdrawn', 'Rejected', 'Withdrawn'],
    ['Rejected', 'Offer', 'Rejected'],
    [null, 'Screening', 'Screening'],
  ])('%s + %s -> %s', (current, incoming, expected) => {
    expect(nextStatus(current, incoming)).toBe(expected);
  });
});

describe('guessSource', () => {
  it.each([
    ['LinkedIn <jobs-noreply@linkedin.com>', 'LinkedIn'],
    ['Indeed <noreply@indeed.com>', 'Indeed'],
    ['JobStreet <no-reply@jobstreet.com.sg>', 'JobStreet'],
    ['MCF <noreply@mycareersfuture.gov.sg>', 'MyCareersFuture'],
    ['Workday <acme@myworkday.com>', 'Other'],
  ])('%s -> %s', (from, source) => expect(guessSource(from)).toBe(source));
});

describe('withRetry', () => {
  const noSleep = async () => {};
  const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { response: { status } });

  it('retries 429 and 5xx responses with backoff, then succeeds', async () => {
    const fn = jest.fn().mockRejectedValueOnce(httpError(429)).mockRejectedValueOnce(httpError(503)).mockResolvedValue('ok');
    const sleep = jest.fn(noSleep);
    await expect(withRetry(fn, { sleep, baseMs: 100 })).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    // exponential: second wait window is larger than the first
    expect(sleep.mock.calls[1][0]).toBeGreaterThanOrEqual(100);
  });

  it('does not retry client errors', async () => {
    const fn = jest.fn().mockRejectedValue(httpError(400));
    await expect(withRetry(fn, { sleep: noSleep })).rejects.toThrow('HTTP 400');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('gives up after the configured number of retries', async () => {
    const fn = jest.fn().mockRejectedValue(httpError(500));
    await expect(withRetry(fn, { sleep: noSleep, retries: 2 })).rejects.toThrow('HTTP 500');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('classifies network resets as transient', () => {
    expect(isTransient(Object.assign(new Error('reset'), { code: 'ECONNRESET' }))).toBe(true);
    expect(isTransient(Object.assign(new Error('x'), { status: 404 }))).toBe(false);
  });
});
