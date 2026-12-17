// Booking logic: validates the request, prices it and sends the two emails.
const nodemailer = require('nodemailer');

const RATE = { veg: 800, nonveg: 1000 }; // keep in step with RATE in index.html
const HOME = 'Mountain Gem Homestay, Gorkhey';
const hits = new Map(); // best-effort limit; resets when the server instance restarts

const clean = (v, max) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);

function parse(body) {
  const b = {
    name: clean(body.name, 60), phone: clean(body.phone, 16), email: clean(body.email, 100),
    checkin: clean(body.checkin, 10), checkout: clean(body.checkout, 10), note: clean(body.note, 400),
    veg: Number(body.veg || 0), nonveg: Number(body.nonveg || 0),
  };
  // no links in the name: it is copied into the email sent to the guest
  if (!b.name || /https?:|www\.|[<>@/]|\.[a-z]{2,}/i.test(b.name)) return { error: 'Please enter your name.' };
  if (!/^[0-9+ -]{10,16}$/.test(b.phone)) return { error: 'Please enter a valid phone number.' };
  if (!/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(b.email)) return { error: 'Please enter a valid email.' };
  const [from, to] = [b.checkin, b.checkout].map(d => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(d) : NaN));
  b.nights = Math.round((to - from) / 864e5);
  if (!(b.nights >= 1 && b.nights <= 30) || from < Date.now() - 2 * 864e5) return { error: 'Please check your dates.' };
  const ok = n => Number.isInteger(n) && n >= 0 && n <= 30;
  if (!ok(b.veg) || !ok(b.nonveg) || b.veg + b.nonveg < 1) return { error: 'Please check the number of guests.' };
  b.total = b.nights * (b.veg * RATE.veg + b.nonveg * RATE.nonveg);
  return { booking: b };
}

const summary = b => [
  `Check in: ${b.checkin}`,
  `Check out: ${b.checkout} (${b.nights} night${b.nights > 1 ? 's' : ''})`,
  `Guests: ${b.veg} veg, ${b.nonveg} non-veg`,
  `Estimate: Rs ${b.total.toLocaleString('en-IN')} (stay and all meals)`,
].join('\n');

async function handleBooking(body, ip, transport) {
  if (!body || typeof body !== 'object') return { status: 400, error: 'Invalid request.' };
  if (body.website) return { status: 200 }; // hidden field filled in: a bot
  const { booking: b, error } = parse(body);
  if (error) return { status: 400, error };

  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < 36e5);
  if (recent.length >= 5) return { status: 429, error: 'Too many requests. Please try again later.' };
  hits.set(ip, [...recent, now]);

  const { SMTP_HOST, SMTP_PORT = '465', SMTP_USER, SMTP_PASS, ADMIN_EMAIL } = process.env;
  if (!transport && !(SMTP_HOST && SMTP_USER && SMTP_PASS && ADMIN_EMAIL)) {
    return { status: 500, error: 'Email booking is not set up yet.' };
  }
  const mail = transport || nodemailer.createTransport({
    host: SMTP_HOST, port: Number(SMTP_PORT), secure: SMTP_PORT === '465',
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
  const from = { name: HOME, address: SMTP_USER || 'bookings@example.com' };

  try {
    await mail.sendMail({
      from, to: ADMIN_EMAIL, replyTo: b.email,
      subject: `New booking request: ${b.name}, ${b.checkin}`,
      text: `You have a new booking request.\n\nName: ${b.name}\nPhone: ${b.phone}\nEmail: ${b.email}\n${summary(b)}\nNote: ${b.note || '-'}`,
    });
  } catch (e) {
    console.error('owner mail failed', e.message);
    return { status: 502, error: 'We could not send your request.' };
  }
  try {
    await mail.sendMail({
      from, to: b.email, replyTo: ADMIN_EMAIL,
      subject: `We have received your request - ${HOME}`,
      text: `Hello ${b.name},\n\nWe have received your booking request. This is not a confirmation yet. We will check availability and get back to you.\n\n${summary(b)}\n\n${HOME}`,
    });
  } catch (e) {
    console.error('guest mail failed', e.message); // the owner already has the request
  }
  return { status: 200 };
}

module.exports = { handleBooking };
