export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10">
      <div aria-hidden className="bg-grid pointer-events-none absolute inset-0 opacity-40" />
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[-180px] h-[440px] w-[760px] -translate-x-1/2 rounded-full bg-primary/20 blur-[140px]"
      />
      <div className="relative z-10 w-full max-w-md">{children}</div>
    </div>
  );
}
