/*
 * サイトの名前（yukue/shared/site.ts に書いてあるもの）。画面の確かめ（scripts/browser-check*.cjs）の共通の部品。
 * 名前を変えても、確かめがそのまま通るように、確かめの側には名前を書かず、ここから読む。
 * （.cjs から TypeScript を読みこまずに済むよう、決まった形の2行だけを文字として読む。形が変わったら、ここで止まる）
 */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '../../../shared/site.ts');
const source = fs.readFileSync(FILE, 'utf8');
const read = name => {
  const m = new RegExp(`^export const ${name}: string = '([^'\\\\]*)';$`, 'm').exec(source);
  if (!m) throw new Error(`${FILE} から ${name} を読めません（「export const ${name}: string = '…';」の1行で書いてください）`);
  return m[1];
};

/** 名前 */
const SITE_NAME = read('SITE_NAME');
/** 名前に付ける札（決まった名前なら空） */
const SITE_TAG = read('SITE_TAG');
/** 名前と札（ページの題の最後に付く） */
const SITE_TITLE = SITE_TAG ? `${SITE_NAME}（${SITE_TAG}）` : SITE_NAME;

module.exports = { SITE_NAME, SITE_TAG, SITE_TITLE };
