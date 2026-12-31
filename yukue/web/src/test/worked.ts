/**
 * このテストのプログラムが、これまでに使った計算の時間（ミリ秒）。読むのにかかる時間を確かめるテストは、時計（performance.now）ではなく、これで計る：
 * ほかの重い仕事が同じパソコンで動いていると、時計の時間は何倍にものびて、正しいコードでも落ちる
 */
export const worked = (): number => {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
};
