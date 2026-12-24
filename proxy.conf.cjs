const target = process.env.SUPERPOS_API_TARGET || 'http://127.0.0.1:8080';
module.exports = {
  '/healthz': target,
  '/readyz': target,
  '/api/**': target,
};
