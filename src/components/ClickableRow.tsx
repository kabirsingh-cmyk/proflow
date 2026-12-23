"use client";

import { useRouter } from "next/navigation";
import type {
  HTMLAttributes,
  KeyboardEvent,
  MouseEvent,
  ReactNode,
} from "react";
import {
  isInteractiveRowTarget,
  isRowActivationKey,
} from "@/lib/clickable-row";

type ClickableTag = "tr" | "li" | "div" | "article";

type ClickableRowProps = HTMLAttributes<HTMLElement> & {
  as?: ClickableTag;
  href?: string | null;
  onOpen?: () => void;
  children: ReactNode;
};

function openRow(
  href: string | null | undefined,
  onOpen: (() => void) | undefined,
  push: (href: string) => void,
) {
  if (onOpen) {
    onOpen();
    return;
  }
  if (href) push(href);
}

export function ClickableRow({
  as = "div",
  href,
  onOpen,
  className,
  children,
  onClick,
  onKeyDown,
  ...rest
}: ClickableRowProps) {
  const router = useRouter();
  const enabled = Boolean(onOpen || href);
  const Tag = as;

  function activate() {
    openRow(href, onOpen, (next) => router.push(next));
  }

  function handleClick(event: MouseEvent<HTMLElement>) {
    onClick?.(event);
    if (!enabled || event.defaultPrevented) return;
    if (isInteractiveRowTarget(event.target, event.currentTarget)) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) return;
    activate();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    onKeyDown?.(event);
    if (!enabled || event.defaultPrevented) return;
    if (event.target !== event.currentTarget) return;
    if (!isRowActivationKey(event.key)) return;
    event.preventDefault();
    activate();
  }

  return (
    <Tag
      {...rest}
      className={[className, enabled ? "clickable-list-row" : null]
        .filter(Boolean)
        .join(" ")}
      tabIndex={enabled ? 0 : rest.tabIndex}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      {children}
    </Tag>
  );
}
