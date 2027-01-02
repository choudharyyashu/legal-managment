import React, { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { integrationService } from '../../../services/integrationService';

/** A $1.00 charge of the test card that LawPay publishes, to the saved trust or operating account. */
export const LawPayTestCharge = () => {
  const [matterId, setMatterId] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const charge = async (accountCategory) => {
    setBusy(true);
    setResult(null);
    try {
      const made = await integrationService.lawPayTestCharge({ matterId: matterId.trim(), amountCents: 100, accountCategory });
      setResult({ ok: true, text: `${made.status}: ${made.transactionId}. Look for the reference ${made.reference} in the test view of LawPay, under the ${accountCategory === 'TRUST' ? 'trust' : 'operating'} account only.` });
    } catch (err) {
      setResult({ ok: false, text: err?.response?.data?.error?.message || err?.message || 'The test charge was not made.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-3 border border-[#D9D6CF] rounded space-y-2">
      <strong className="block text-xs text-[#06244B]">Test charge of $1.00</strong>
      <p className="text-[11px] text-[#667085]">Uses the saved settings and LawPay&apos;s published test card. No real card is charged, and no invoice or trust entry is changed.</p>
      <label className="block text-xs text-[#202A35]" htmlFor="lawpay-test-matter">Matter number</label>
      <input
        id="lawpay-test-matter"
        value={matterId}
        onChange={(e) => setMatterId(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
        className="w-full text-xs rounded border border-[#D9D6CF] bg-white py-2 px-3"
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy || !matterId.trim()} onClick={() => charge('TRUST')}>Charge trust account</Button>
        <Button type="button" variant="outline" disabled={busy || !matterId.trim()} onClick={() => charge('OPERATING')}>Charge operating account</Button>
      </div>
      {result && <p role="status" className={`text-xs ${result.ok ? 'text-[#287A55]' : 'text-[#B42318]'}`}>{result.text}</p>}
    </div>
  );
};
