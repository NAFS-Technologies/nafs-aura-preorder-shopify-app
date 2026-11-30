import {readFileSync} from 'node:fs';

const locale=JSON.parse(readFileSync(new URL('../../extensions/app-home/locales/en.default.json',import.meta.url)));
globalThis.shopify={i18n:{translate(key){
 const value=key.split('.').reduce((object,part)=>object?.[part],locale);
 if(typeof value!=='string')throw Error(`Missing translation ${key}`);
 return value;
}}};
