import './site.css';
import type { SiteData } from './types';
import { initHero } from './hero';
import { initViewer } from './viewer';
import { WHATSAPP_NUMBER, WHATSAPP_MESSAGE, YOUTUBE_URL, FORM_ENDPOINT, INSTAGRAM_URL } from './config';

const data: SiteData = JSON.parse(document.getElementById('site-data')!.textContent!);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

$('year').textContent = String(new Date().getFullYear());

// ── hero: the static <img> paints first; WebGL starts after first paint ──
const hint = $('hero-hint');
let hero: { step: (d: number) => void } | null = null;
const startHero = () => {
  hero = initHero({
    canvas: $<HTMLCanvasElement>('hero-canvas'),
    stage: $('hero-stage'),
    heroImg: document.getElementById('hero-img') as HTMLImageElement | null,
    prints: data.hero,
    placeholder: data.placeholder,
    reduced,
    onFirstInteract: () => hint.classList.add('gone'),
  });
};
if ('requestIdleCallback' in window) requestIdleCallback(startHero, { timeout: 1500 });
else setTimeout(startHero, 250);
if (data.placeholder) $('hero-plate-note').hidden = false;
$('print-prev').addEventListener('click', () => hero?.step(-1));
$('print-next').addEventListener('click', () => hero?.step(1));
document.addEventListener('keydown', (e) => {
  if (document.getElementById('viewer')!.hidden === false) return;
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (e.key === 'ArrowRight') hero?.step(1);
  if (e.key === 'ArrowLeft') hero?.step(-1);
});

// ── menu ──
const menu = $('menu');
const menuOpen = $('menu-open');
$('menu-open').addEventListener('click', () => { menu.hidden = false; $('menu-close').focus(); });
const closeMenu = () => { menu.hidden = true; menuOpen.focus(); };
$('menu-close').addEventListener('click', closeMenu);
menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => { menu.hidden = true; }));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) closeMenu(); });

// ── fixed call to action: appears after the first screen, hides at the form ──
const cta = $('cta-bar');
let pastHero = false, atBooking = false;
const setCta = () => { cta.hidden = !pastHero || atBooking; };
new IntersectionObserver((e) => { pastHero = !e[0].isIntersecting; setCta(); })
  .observe(document.querySelector('.hero')!);
new IntersectionObserver((e) => { atBooking = e[0].isIntersecting; setCta(); }, { threshold: 0.15 })
  .observe(document.querySelector('.booking')!);

// ── confirmed-facts wiring: buttons stay hidden until config.ts is filled in ──
if (WHATSAPP_NUMBER) {
  const b = $<HTMLAnchorElement>('whatsapp-btn');
  b.href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(WHATSAPP_MESSAGE)}`;
  b.hidden = false;
}
if (YOUTUBE_URL) {
  const y = $<HTMLAnchorElement>('youtube-link');
  y.href = YOUTUBE_URL;
  y.hidden = false;
}

// ── booking form: visible labels, inline errors, honest delivery ──
const form = $<HTMLFormElement>('booking-form');
const note = $('form-note');
const success = $('form-success');
const fields: [string, (v: string) => boolean][] = [
  ['name', (v) => v.trim().length > 0],
  ['contact', (v) => /\S+@\S+\.\S+/.test(v) || v.replace(/\D/g, '').length >= 7],
  ['event', (v) => v.trim().length > 0],
];
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  let ok = true;
  for (const [name, valid] of fields) {
    const input = $<HTMLInputElement>(`f-${name}`);
    const bad = !valid(input.value);
    input.closest('.field')!.classList.toggle('bad', bad);
    $(`e-${name}`).hidden = !bad;
    if (bad && ok) input.focus();
    if (bad) ok = false;
  }
  if (!ok) return;

  if (!FORM_ENDPOINT) {
    note.innerHTML = `The enquiry form is not connected yet — please message Shikhar ` +
      `<a href="${INSTAGRAM_URL}" target="_blank" rel="noreferrer">on Instagram</a> instead.`;
    note.hidden = false;
    return;
  }
  const btn = $<HTMLButtonElement>('booking-submit');
  btn.disabled = true;
  btn.textContent = 'Sending…';
  try {
    const body = Object.fromEntries(new FormData(form).entries());
    const res = await fetch(FORM_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(String(res.status));
    form.reset();
    form.querySelectorAll('.booking-submit, .field').forEach((el) => (el as HTMLElement).style.display = 'none');
    success.hidden = false;
  } catch {
    note.innerHTML = `That didn't send. Please try again, or message Shikhar ` +
      `<a href="${INSTAGRAM_URL}" target="_blank" rel="noreferrer">on Instagram</a>.`;
    note.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Send enquiry';
  }
});

// ── develop the first wall photo once, when it first comes into view ──
const firstWall = document.querySelector('.wall-link picture');
if (firstWall && !reduced) {
  const io = new IntersectionObserver((e) => {
    if (e[0].isIntersecting) {
      firstWall.parentElement!.classList.add('develop-once');
      io.disconnect();
    }
  }, { threshold: 0.4 });
  io.observe(firstWall);
}

// ── viewer (wall + albums) ──
initViewer(data);
