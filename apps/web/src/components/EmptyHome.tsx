import { Moon, PanelLeftOpen, Sun } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '../store';
import {
  setMobileSidebarOpen,
  toggleSidebar,
  toggleTheme,
} from '../store/uiSlice';
import { Composer } from './Composer';
import { KoraMark } from './KoraMark';

interface EmptyHomeProps {
  isStreaming: boolean;
  onSend: (content: string) => void;
  onStop: () => void;
}

function getTimeOfDayGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function EmptyHome({ isStreaming, onSend, onStop }: EmptyHomeProps) {
  const dispatch = useAppDispatch();
  const user = useAppSelector((state) => state.auth.user);
  const { theme, sidebarOpen } = useAppSelector((state) => state.ui);

  const firstName = user?.name?.trim().split(/\s+/)[0] || 'there';
  const greeting = getTimeOfDayGreeting();

  return (
    <div className="flex h-full flex-col">
      {/* Top minimal bar */}
      <header className="flex h-[56px] shrink-0 items-center justify-between px-4">
        <div className="flex items-center gap-2">
          {!sidebarOpen && (
            <button
              type="button"
              onClick={() => dispatch(toggleSidebar())}
              title="Open sidebar"
              aria-label="Open sidebar"
              className="hidden lg:flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <PanelLeftOpen size={18} />
            </button>
          )}
          <button
            type="button"
            onClick={() => dispatch(setMobileSidebarOpen(true))}
            title="Open sidebar"
            aria-label="Open sidebar"
            className="flex lg:hidden h-8 w-8 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <PanelLeftOpen size={18} />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => dispatch(toggleTheme())}
            title={
              theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'
            }
            aria-label="Toggle theme"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
          </button>
        </div>
      </header>

      {/* Optically centered greeting + composer (~40% from top) */}
      <div className="flex flex-1 flex-col items-center justify-center pb-[12vh]">
        <div className="mb-7 flex items-center gap-3.5 px-4 text-center">
          <KoraMark size={36} className="shrink-0" />
          <h1 className="font-serif-editorial text-[28px] md:text-[40px] font-normal leading-tight text-[var(--text-primary)]">
            {greeting}, {firstName}
          </h1>
        </div>

        <Composer isStreaming={isStreaming} onSend={onSend} onStop={onStop} />
      </div>
    </div>
  );
}
