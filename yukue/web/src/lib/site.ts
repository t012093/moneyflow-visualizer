/**
 * このサイトを運営する人と、連絡先のページ（ビルドのときに決める。公開する人が入れる：yukue/docs/publish.md）。
 * 入れていなければ、「このサイトについて」に運営の行を出さない（だれのものか分からない名前や、開けないリンクを出さない）。
 * どんな値を使えるかの決まりは lib/siteSettings.ts（使えない値は、ビルドのときに知らせる）
 */
import { contactOf, operatorOf } from './siteSettings.ts';

/** 運営する人・団体の名前（VITE_YUKUE_OPERATOR）。使えないものは null */
export const operatorName = (raw: string | undefined = import.meta.env.VITE_YUKUE_OPERATOR as string | undefined): string | null => operatorOf(raw);

/** 連絡先のページ（VITE_YUKUE_CONTACT_URL）。使えないものは null */
export const contactUrl = (raw: string | undefined = import.meta.env.VITE_YUKUE_CONTACT_URL as string | undefined): string | null => contactOf(raw);
