import type { ReactNode } from 'react';
import { DocumentsDrawer } from '../components/DocumentsDrawer';
import { MemoriesDrawer } from '../components/MemoriesDrawer';
import { Sidebar } from '../components/Sidebar';
import { useAppDispatch, useAppSelector } from '../store';
import { closeDrawer, setMobileSidebarOpen } from '../store/uiSlice';

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const dispatch = useAppDispatch();
  const { sidebarOpen, mobileSidebarOpen, activeDrawer } = useAppSelector(
    (state) => state.ui,
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[var(--bg-main)] text-[var(--text-primary)]">
      {/* Desktop collapsible sidebar (288px) */}
      <div
        className={`hidden lg:block h-full shrink-0 overflow-hidden transition-[width] duration-200 ease-out ${
          sidebarOpen ? 'w-[288px]' : 'w-0'
        }`}
      >
        <Sidebar />
      </div>

      {/* Mobile off-canvas sidebar drawer */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/30"
            onClick={() => dispatch(setMobileSidebarOpen(false))}
          />
          <div className="relative z-50 h-full">
            <Sidebar />
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-main)]">
        {children}
      </main>

      {/* Right Slide-Over Drawers (380px) */}
      {activeDrawer !== 'none' && (
        <>
          <div
            className="fixed inset-0 z-30 bg-black/20 xl:hidden"
            onClick={() => dispatch(closeDrawer())}
          />
          <div className="fixed right-0 top-0 bottom-0 z-40 flex h-full xl:static xl:z-auto">
            {activeDrawer === 'documents' && <DocumentsDrawer />}
            {activeDrawer === 'memories' && <MemoriesDrawer />}
          </div>
        </>
      )}
    </div>
  );
}
