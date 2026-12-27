import { useEffect, useState } from "react";

/** 모바일(앱) 레이아웃 여부 — portal.css의 860px 분기와 동일한 기준 */
export function useIsMobile(max = 860) {
  const q = `(max-width: ${max}px)`;
  const [m, setM] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [q]);
  return m;
}
