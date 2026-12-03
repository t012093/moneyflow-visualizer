/**
 * Server-Sent Events（text/event-stream）を読む。「AIに聞く」の答えは、この形で少しずつ届く（yukue/shared/chat.ts）。
 * 決まり（WHATWG の HTML の「Server-sent events」）のうち、使う分だけを実装している：
 *   ・行の終わりは LF・CRLF・CR のどれでもよい（届いたかたまりの境目で CR と LF が分かれても、1つの終わりとして読む）
 *   ・「:」で始まる行は注釈（サーバーが無通信で切られないように送る「: ping」など）で、読み飛ばす
 *   ・「event:」は種類、「data:」は中身（何行もあれば改行でつなぐ）。コロンの後ろの空白は1つだけ外す
 *   ・空行で1つのイベントになる。最後に空行がないまま終わったイベントは、届かなかったものとして捨てる
 * バイトから文字にするときは TextDecoder の stream を使うので、日本語の1文字がかたまりの境目で分かれても壊れない。
 */

export interface SseMessage {
  /** event の行（なければ 'message'） */
  event: string;
  data: string;
}

export class SseParser {
  private readonly emit: (m: SseMessage) => void;
  private buf = '';
  /** 前のかたまりが CR で終わった（次の先頭の LF は、同じ行の終わり） */
  private skipLf = false;
  private event = '';
  private data: string[] = [];

  constructor(emit: (m: SseMessage) => void) {
    this.emit = emit;
  }

  /** 届いた文字を足す。行がそろったところから読む */
  push(text: string): void {
    const s = this.skipLf && text.startsWith('\n') ? text.slice(1) : text;
    if (text) this.skipLf = false;
    this.buf += s;
    let start = 0;
    const b = this.buf;
    for (let i = 0; i < b.length; i++) {
      const c = b.charCodeAt(i);
      if (c !== 10 && c !== 13) continue;
      this.line(b.slice(start, i));
      if (c === 13) {
        if (i + 1 < b.length) {
          if (b.charCodeAt(i + 1) === 10) i++;
        } else this.skipLf = true;
      }
      start = i + 1;
    }
    this.buf = b.slice(start);
  }

  /** 流れの終わり。空行で閉じていないイベントは捨てる */
  end(): void {
    this.buf = '';
    this.event = '';
    this.data = [];
    this.skipLf = false;
  }

  private line(l: string): void {
    if (l === '') {
      if (this.data.length) this.emit({ event: this.event || 'message', data: this.data.join('\n') });
      this.event = '';
      this.data = [];
      return;
    }
    if (l.startsWith(':')) return;
    const cut = l.indexOf(':');
    const field = cut < 0 ? l : l.slice(0, cut);
    let value = cut < 0 ? '' : l.slice(cut + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') this.event = value;
    else if (field === 'data') this.data.push(value);
    // id・retry など、ほかの項目は使わない
  }
}

/**
 * 応答の本文（バイトの流れ）から、イベントを1つずつ取り出す。
 * 流れが終わったら（途中で切れても）おしまいにする。done が来たかどうかは、読む側が見る。
 * 読む側が途中でやめたときは、本文の読み取りを取り消して、通信を閉じる。
 */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseMessage, void, undefined> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const queue: SseMessage[] = [];
  const parser = new SseParser(m => queue.push(m));
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parser.push(decoder.decode(value, { stream: true }));
      while (queue.length) yield queue.shift() as SseMessage;
    }
    finished = true;
    parser.push(decoder.decode());
    parser.end();
    while (queue.length) yield queue.shift() as SseMessage;
  } finally {
    if (!finished) reader.cancel().catch(() => undefined);
    try {
      reader.releaseLock();
    } catch {
      // 読み取りの途中なら、取り消しで閉じる
    }
  }
}
