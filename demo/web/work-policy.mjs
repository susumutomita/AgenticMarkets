export const initialBalance = 500;
export const scenarios = Object.freeze(['accepted', 'rejected', 'over-budget']);
const policy = Object.freeze({
  contact: 'ops@example.test',
  name: 'Weekly report',
  timezone: 'UTC',
});
const requestedPrice = 125;
export function buyer(mode, budget) {
  return {
    task: 'Prepare the weekly report configuration for the operations team.',
    price: requestedPrice,
    limit: budget ?? (mode === 'over-budget' ? 100 : 150),
    requirements: policy,
  };
}

export function worker(order, mode) {
  // The worker can propose an artifact; it cannot set its own acceptance status.
  return {
    contact: order.requirements.contact,
    name: order.requirements.name,
    timezone: mode === 'rejected' ? 'PST' : order.requirements.timezone,
  };
}

export function checkArtifact(order, artifact) {
  const errors = Object.entries(order.requirements)
    .filter(([key, value]) => artifact[key] !== value)
    .map(([key, value]) => `${key} must be ${value}`);
  if (Object.keys(artifact).length !== Object.keys(order.requirements).length) {
    errors.push('Unexpected fields in the artifact');
  }
  return errors;
}
