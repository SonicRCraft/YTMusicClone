import React, { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../context/AppContext";

interface SearchBarProps {
  onSubmitSearch: (query: string) => void;
}

export const SearchBar: React.FC<SearchBarProps> = ({ onSubmitSearch }) => {
  const { searchQuery, setSearchQuery, navigate } = useApp();
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Keyboard shortcut '/' to focus search bar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Close suggestions dropdown on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  // Debounced autocomplete suggestions
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.suggestions(q);
        setSuggestions(res);
      } catch {
        setSuggestions([]);
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setOpen(false);
    navigate({ name: "search" });
    onSubmitSearch(q);
  };

  return (
    <div ref={containerRef} className="relative flex-1 max-w-2xl">
      <form onSubmit={handleSubmit} className="relative flex items-center">
        <Search className="w-4 h-4 text-violet-400/80 absolute left-4 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={searchQuery}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setOpen(true);
          }}
          placeholder="Cari lagu, artis, album, atau playlist... (tekan /)"
          className="w-full bg-[#111425] border border-white/10 focus:border-violet-400/70 focus:outline-none rounded-full pl-10 pr-10 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors"
        />
        {searchQuery ? (
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setSuggestions([]);
              inputRef.current?.focus();
            }}
            className="absolute right-3.5 text-zinc-400 hover:text-zinc-100"
            aria-label="Hapus pencarian"
          >
            <X className="w-4 h-4" />
          </button>
        ) : null}
      </form>

      {open && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 mt-1.5 bg-[#111425] border border-white/10 rounded-2xl shadow-2xl overflow-hidden z-40">
          {suggestions.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                setSearchQuery(item);
                setOpen(false);
                navigate({ name: "search" });
                onSubmitSearch(item);
              }}
              className="w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm text-zinc-200 hover:bg-zinc-800 transition-colors"
            >
              <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <span className="truncate">{item}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
