"use client";

import React from "react";

interface LogoProps {
  size?: "sm" | "md" | "lg";
  showText?: boolean;
  subtitle?: string;
  className?: string;
}

export function Logo({
  size = "md",
  showText = true,
  subtitle = "Meta WABA Platform",
  className = "",
}: LogoProps) {
  const fullHeightClass = {
    sm: "h-8",
    md: "h-10",
    lg: "h-12",
  }[size];

  const iconSizeClass = {
    sm: "h-7 w-7",
    md: "h-9 w-9",
    lg: "h-11 w-11",
  }[size];

  if (!showText) {
    return (
      <div className={`inline-flex items-center ${className}`}>
        <img
          src="/icon.svg"
          alt="NotifyIQ"
          className={`${iconSizeClass} w-auto object-contain select-none transition-transform group-hover:scale-105`}
        />
      </div>
    );
  }

  const altText = subtitle ? `NotifyIQ — ${subtitle}` : "NotifyIQ";

  return (
    <div className={`inline-flex items-center ${className}`}>
      {/* Light mode logo (matching frontend auth & light surfaces) */}
      <img
        src="/logos/NotifyIQ.png"
        alt={altText}
        className={`${fullHeightClass} w-auto max-w-[180px] object-contain select-none dark:hidden transition-transform group-hover:scale-[1.02]`}
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).src = "/notifyiq-logo.svg";
        }}
      />
      {/* Dark mode logo (matching frontend dark sidebar) */}
      <img
        src="/logos/NotifyIQ-white.svg"
        alt={altText}
        className={`${fullHeightClass} w-auto max-w-[180px] object-contain select-none hidden dark:block transition-transform group-hover:scale-[1.02]`}
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).src = "/logos/NotifyIQ-white.png";
        }}
      />
    </div>
  );
}
