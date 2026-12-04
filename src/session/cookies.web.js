// Web preview has no native cookie store; the real app uses cookies.js.
const noop = async () => {};

export default {
  flush: noop,
  get: async () => ({}),
  clearAll: noop,
};
