import { createContext, useContext, useState } from 'react';
import EN from './i18n/en.js';

// Vietnamese is the source language: UI strings are written in Vietnamese and looked up in the English
// dictionary when English is selected. Missing entries fall back to the Vietnamese text.
// tx('Còn {n} chỗ', { n: 5 }) -> "Còn 5 chỗ" / "5 left"

export const LANGS = [
  { code: 'vi', label: 'Tiếng Việt', short: 'VI' },
  { code: 'en', label: 'English', short: 'EN' },
];

const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('lang') : null;
let current = stored === 'en' ? 'en' : 'vi';
if (typeof document !== 'undefined') document.documentElement.lang = current;

export const getLang = () => current;
export const locale = () => (current === 'en' ? 'en-US' : 'vi-VN');

export function tx(s, vars) {
  if (s == null) return s;
  let out = current === 'en' ? (EN[s] ?? s) : s;
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return out;
}

const LangContext = createContext({ lang: current, setLang: () => {} });

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(current);
  const setLang = (l) => {
    current = l === 'en' ? 'en' : 'vi';
    localStorage.setItem('lang', current);
    document.documentElement.lang = current;
    setLangState(current);
  };
  return <LangContext.Provider value={{ lang, setLang }}>{children}</LangContext.Provider>;
}

// Components that call this re-render when the language changes (App does, so the whole tree follows).
export const useLang = () => useContext(LangContext);

// Module-level label tables are written once at import time, so wrap them in tmap(): string values are
// translated each time they are read, in the language active at that moment. Works for nested objects/arrays.
const proxies = new WeakMap();
export function tmap(obj) {
  if (proxies.has(obj)) return proxies.get(obj); // stable identity: safe in hook dependency lists
  const p = new Proxy(obj, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv);
      if (typeof v === 'string') return tx(v);
      if (v && typeof v === 'object') return tmap(v);
      return v;
    },
  });
  proxies.set(obj, p);
  return p;
}
