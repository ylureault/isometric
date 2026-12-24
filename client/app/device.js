// Sur quel appareil est-on ? Sert à donner la bonne marche à suivre, jamais à interdire.

const ua = navigator.userAgent;
export const ios = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1);
export const android = /Android/.test(ua);
export const phone = ios || android || /Mobile/i.test(ua);
// Le navigateur caché dans une autre application (LinkedIn, Instagram…) : souvent, il n'a pas droit au micro.
export const inApp = /FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Snapchat|Twitter|TikTok|musical_ly|Pinterest|WhatsApp|Line\/|; wv\)/i.test(ua) || (ios && !/Safari\//.test(ua) && !navigator.standalone);
// Sur Android, un lien peut demander Chrome. L'iPhone n'offre rien de tel : on copie le lien.
export const chromeLink = (url) => 'intent://' + url.replace(/^https?:\/\//, '').replace(/#.*/, '') + '#Intent;scheme=https;package=com.android.chrome;end';
