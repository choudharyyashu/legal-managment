/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * LawPay (8am, formerly AffiniPay) payment gateway, as documented at https://developers.8am.com/reference/api
 *
 * The gateway does not say whether a secret key is a test key. So a test charge never takes a card or a token from the
 * caller: it uses only the test card number that LawPay publishes, which no live account can charge.
 */

import { AppError } from '../../errors/AppError.js';
import { fetchWithRetry } from './http-retry.js';

const BASE = 'https://api.8am.com';
const TEST_CARD = { type: 'card', number: '4242424242424242', exp_month: 12, cvv: '123', name: 'LegalPro Test', address1: '123 Test St', city: 'Salt Lake City', state: 'UT', postal_code: '84101', country: 'US' };

/** The key is the user name; the password is empty. */
const headers = (key: string) => ({ Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}`, 'Content-Type': 'application/json' });

export interface LawPayAccount {
  id: string;
  status?: string;
  trust_account?: boolean | string;
  name?: string;
}

/** The words of the gateway's own error, without anything we sent. */
export function lawPayError(json: any): string {
  const said = (Array.isArray(json?.messages) ? json.messages : []).map((m: any) => (typeof m === 'string' ? m : m?.message)).filter(Boolean);
  return said.join('; ') || json?.message || 'The gateway gave no reason';
}

export async function lawPayGet(key: string, path: string): Promise<{ ok: boolean; status: number; json: any }> {
  const res = await fetchWithRetry(`${BASE}${path}`, { headers: headers(key) });
  return { ok: res.ok, status: res.status, json: await res.json().catch(() => ({})) };
}

/** Never repeated on its own: the first try may have gone through. */
async function post(key: string, path: string, body: unknown): Promise<{ ok: boolean; status: number; json: any }> {
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: headers(key), body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  return { ok: res.ok, status: res.status, json: await res.json().catch(() => ({})) };
}

/** What is wrong with a configured account, or an empty string. */
export function accountProblem(merchant: any, accountId: string, category: 'TRUST' | 'OPERATING'): string {
  const accounts: LawPayAccount[] = [...(merchant?.merchant_accounts || []), ...(merchant?.ach_accounts || [])];
  const found = accounts.find((a) => a.id === accountId);
  const name = category === 'TRUST' ? 'Trust' : 'Operating';
  if (!found) return `The ${name} Account ID does not belong to this secret key`;
  if (found.status && found.status !== 'ACTIVE') return `The ${name} account is ${String(found.status).toLowerCase()} at LawPay`;
  if (found.trust_account === undefined) return `LawPay does not say whether the ${name} account is a trust account`;
  const isTrust = String(found.trust_account) === 'true';
  if (isTrust !== (category === 'TRUST')) return `The ${name} Account ID is ${isTrust ? 'a trust' : 'not a trust'} account at LawPay`;
  return '';
}

/** One charge of the published test card. */
export async function chargeTestCard(input: { publicKey: string; secretKey: string; accountId: string; category: 'TRUST' | 'OPERATING'; amountCents: number; reference: string; sourceId: string }) {
  const merchant = await lawPayGet(input.secretKey, '/v1/merchant');
  if (!merchant.ok) throw AppError.badRequest(`LawPay refused the secret key (${merchant.status}): ${lawPayError(merchant.json)}`, 'LAWPAY_SANDBOX_ERROR');
  const problem = accountProblem(merchant.json, input.accountId, input.category);
  if (problem) throw AppError.badRequest(`${problem}. Nothing was charged.`, 'LAWPAY_ACCOUNT_MISMATCH');

  const token = await post(input.publicKey, '/v1/tokens', { ...TEST_CARD, exp_year: new Date().getFullYear() + 2 });
  if (!token.ok || !token.json.id) throw AppError.badRequest(`LawPay did not accept the test card (${token.status}): ${lawPayError(token.json)}`, 'LAWPAY_SANDBOX_ERROR');

  let charge;
  try {
    charge = await post(input.secretKey, '/v1/charges', { amount: input.amountCents, currency: 'USD', method: token.json.id, account_id: input.accountId, reference: input.reference, source_id: input.sourceId });
  } catch {
    throw new AppError(`LawPay did not answer, so it is not known whether the test charge was made. Look for the reference ${input.reference} in LawPay before trying again.`, 502, 'LAWPAY_RESULT_UNKNOWN');
  }
  if (!charge.ok || charge.json.status === 'FAILED') {
    throw AppError.badRequest(`LawPay refused the test charge (${charge.status}): ${charge.json.failure_code || lawPayError(charge.json)}`, 'LAWPAY_SANDBOX_ERROR');
  }
  return charge.json;
}
