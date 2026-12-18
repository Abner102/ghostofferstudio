import { storefront, checkout } from './studio-billing.js';
import { notFound } from '../utils/http.js';
export async function getSubscriptionStatus(userId) {
  return (await storefront(userId)).passes;
}
export async function initiateManualRenewal(user, id) {
  const pass = (await getSubscriptionStatus(user.id)).find((p) => p.id === id && p.active);
  if (!pass) throw notFound();
  return checkout(user, pass.plan.code, false, { selected: pass.selected, period: pass.plan.period });
}
