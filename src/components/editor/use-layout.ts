import { useEffect, useState } from "react";

export const PHONE_MAX = 720;

export function isPhoneWidth(width: number) {
  return width < PHONE_MAX;
}

function readLayout() {
  if (typeof window === "undefined") {
    return { width: 390, height: 844, docked: false, phone: true, tablet: false };
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  const phone = isPhoneWidth(width);
  const docked = width >= 960 && width >= height;
  return { width, height, docked, phone, tablet: !phone && !docked };
}

export function useWorkspaceLayout() {
  const [layout, setLayout] = useState(readLayout);
  useEffect(() => {
    const read = () => setLayout(readLayout());
    read();
    window.addEventListener("resize", read);
    window.addEventListener("orientationchange", read);
    return () => {
      window.removeEventListener("resize", read);
      window.removeEventListener("orientationchange", read);
    };
  }, []);
  return layout;
}
