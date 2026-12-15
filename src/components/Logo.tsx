/** 「词」的对话框与「加」号，和主屏图标使用同一印色。 */
export default function Logo({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" aria-hidden focusable="false">
      <path fill="#dc4225" d="M14 4h36a12 12 0 0 1 12 12v23a12 12 0 0 1-12 12H31L12 62l3-11h-1A12 12 0 0 1 2 39V16A12 12 0 0 1 14 4Z" />
      <path d="M32 15v25M19.5 27.5h25" stroke="#fffdf8" strokeWidth="7" strokeLinecap="round" />
    </svg>
  );
}
