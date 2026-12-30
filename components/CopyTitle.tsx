import { Check, Copy, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function CopyTitle({ title }: { title: string }) {
  const [feedback, setFeedback] = useState("");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy(event: React.MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    let message = "已复制";
    try {
      await navigator.clipboard.writeText(title);
    } catch {
      // Keep the full title selectable even when its visible text is truncated.
      const label = button.previousElementSibling;
      if (label && button.isConnected) window.getSelection()?.selectAllChildren(label);
      message = "复制失败，请手动复制";
    }
    if (!button.isConnected) return;
    window.clearTimeout(timer.current);
    setFeedback(message);
    timer.current = window.setTimeout(() => setFeedback(""), message === "已复制" ? 1500 : 4000);
  }

  const Icon = !feedback ? Copy : feedback === "已复制" ? Check : TriangleAlert;
  return (
    <button type="button" className="copy-title" aria-label={`复制标题：${title}`} title={feedback || "复制标题"}
      onClick={copy}>
      <Icon size={15} aria-hidden />
      <span aria-live="polite" className="copy-feedback">{feedback}</span>
    </button>
  );
}
