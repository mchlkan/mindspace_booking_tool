import { UserRound } from "lucide-react";
import Image from "next/image";

/** Round head shot of a host, or a neutral person icon without a photo. */
export function Avatar({ url, size = 24, className = "" }: { url: string | null | undefined; size?: number; className?: string }) {
  const box = `inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`;
  if (!url) {
    return (
      <span className={`${box} bg-sand-200 text-navy-500`} style={{ width: size, height: size }} aria-hidden>
        <UserRound style={{ width: size * 0.6, height: size * 0.6 }} strokeWidth={1.5} />
      </span>
    );
  }
  return (
    <Image
      src={url}
      alt=""
      width={size}
      height={size}
      className={`${box} object-cover ring-1 ring-sand-200`}
      style={{ width: size, height: size }}
    />
  );
}
