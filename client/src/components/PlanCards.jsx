import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Crown, Gem, Lock, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { naira } from '../lib/format';
import { ErrorBox, Spinner } from './ui';

/**
 * Membership plans. The Pay button asks the API to start a Paystack checkout; the price
 * is set by the server. VVIP shows as unavailable until Super Admin activates it.
 */
export default function PlanCards({ plans = [], mode = 'buy', currentTier }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const pay = async (tier) => {
    setBusy(tier);
    setError(null);
    try {
      const r = await api('/payments/initialize', { method: 'POST', body: { tier } });
      window.location.assign(r.authorizationUrl);
    } catch (err) {
      setError(err.message);
      setBusy(null);
    }
  };

  return (
    <div>
      {error && <div className="mb-4"><ErrorBox error={error} /></div>}
      <div className={`grid gap-6 ${plans.length > 1 ? 'md:grid-cols-2' : 'mx-auto max-w-md'}`}>
        {plans.map((p) => {
          const vvip = p.tier === 'vvip';
          return (
            <div key={p.tier}
              className={`relative flex flex-col overflow-hidden rounded-2xl p-6 shadow-sm ${vvip
                ? 'bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white ring-2 ring-gold-400'
                : 'border-2 border-gold-300 bg-gradient-to-b from-gold-50 to-white'}`}>
              {p.image_url && <img src={p.image_url} alt="" className="-mx-6 -mt-6 mb-5 h-36 w-[calc(100%+3rem)] max-w-none object-cover" />}
              <div className="mb-3 flex items-center gap-2">
                {vvip ? <Gem className="h-6 w-6 text-gold-300" /> : <Crown className="h-6 w-6 text-gold-500" />}
                <h3 className={`text-xl font-bold ${vvip ? 'text-gold-300' : 'text-slate-900'}`}>{p.name}</h3>
              </div>
              {p.tagline && <p className={`mb-4 text-sm ${vvip ? 'text-slate-300' : 'text-slate-600'}`}>{p.tagline}</p>}
              <p className="mb-5">
                <span className={`text-4xl font-extrabold ${vvip ? 'text-white' : 'text-slate-900'}`}>{naira(p.price_naira)}</span>
                <span className={`ml-1 text-sm ${vvip ? 'text-slate-400' : 'text-slate-500'}`}>one-time</span>
              </p>
              <ul className="mb-6 flex-1 space-y-2">
                {(p.benefits || []).map((b) => (
                  <li key={b} className="flex gap-2 text-sm">
                    <Check className={`mt-0.5 h-4 w-4 shrink-0 ${vvip ? 'text-gold-300' : 'text-brand-green'}`} />
                    <span className={vvip ? 'text-slate-200' : 'text-slate-700'}>{b}</span>
                  </li>
                ))}
              </ul>

              {mode === 'info' ? (
                p.available ? (
                  <Link to="/register" className={`btn ${vvip ? 'btn-gold' : 'btn-green'} w-full`}>Get started</Link>
                ) : (
                  <p className={`rounded-lg px-3 py-2 text-center text-sm ${vvip ? 'bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
                    <Lock className="mr-1 inline h-4 w-4" /> {p.unavailable_message}
                  </p>
                )
              ) : p.owned || (currentTier && currentTier === p.tier) ? (
                <p className={`rounded-lg px-3 py-2 text-center text-sm font-semibold ${vvip ? 'bg-white/10 text-gold-300' : 'bg-green-50 text-green-800'}`}>
                  <ShieldCheck className="mr-1 inline h-4 w-4" /> Included in your membership
                </p>
              ) : !p.available ? (
                <p className={`rounded-lg px-3 py-2 text-center text-sm ${vvip ? 'bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
                  <Lock className="mr-1 inline h-4 w-4" /> {p.unavailable_message}
                </p>
              ) : (
                <button className={`btn ${vvip ? 'btn-gold' : 'btn-green'} w-full py-3 text-base`} disabled={Boolean(busy)} onClick={() => pay(p.tier)}>
                  {busy === p.tier ? <><Spinner className="h-4 w-4" /> Opening secure checkout…</> : `Pay ${naira(p.price_naira)} with Paystack`}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {mode !== 'info' && (
        <p className="mt-4 flex items-center justify-center gap-1 text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 text-brand-green" /> Payments are processed securely by Paystack. Your membership is upgraded once Paystack confirms the payment.
        </p>
      )}
    </div>
  );
}
