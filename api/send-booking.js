// Vercel serverless function: POST /api/send-booking
const { handleBooking } = require('../lib/booking');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; } catch { body = null; }
  const { status, error } = await handleBooking(body, ip);
  res.status(status).json(error ? { error } : { ok: true });
};
