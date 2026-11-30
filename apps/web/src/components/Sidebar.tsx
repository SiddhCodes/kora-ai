import { useEffect, useRef, useState } from 'react';
import { useMatch, useNavigate } from 'react-router';
import {
  Brain,
  Check,
  ChevronUp,
  FileText,
  LogOut,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { useAppDispatch, useAppSelector } from '../store';
import {
  apiSlice,
  useDeleteThreadMutation,
  useGetDocumentsQuery,
  useGetMemoriesQuery,
  useGetThreadsQuery,
  useLogoutMutation,
  useRenameThreadMutation,
} from '../store/apiSlice';
import {
  openDrawer,
  requestNewChat,
  requestSearchChatsFocus,
  setChatSearchQuery,
  setMobileSidebarOpen,
  toggleSidebar,
  toggleTheme,
} from '../store/uiSlice';
import { KoraMark } from './KoraMark';

export function Sidebar() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const threadMatch = useMatch('/c/:threadId');
  const routeThreadId = threadMatch?.params.threadId;

  const user = useAppSelector((state) => state.auth.user);
  const {
    theme,
    activeDrawer,
    chatSearchQuery,
    searchInputFocusedNonce,
  } = useAppSelector((state) => state.ui);

  const { data: threadsData } = useGetThreadsQuery();
  const { data: docsData } = useGetDocumentsQuery();
  const { data: memoriesData } = useGetMemoriesQuery();
  const [renameThread] = useRenameThreadMutation();
  const [deleteThread] = useDeleteThreadMutation();
  const [logout] = useLogoutMutation();

  const [showSearchInput, setShowSearchInput] = useState(false);
  const [menuThreadId, setMenuThreadId] = useState<string | null>(null);
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const threadMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (searchInputFocusedNonce > 0) {
      setShowSearchInput(true);
      window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 20);
    }
  }, [searchInputFocusedNonce]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(target)
      ) {
        setAccountMenuOpen(false);
      }
      if (threadMenuRef.current && !threadMenuRef.current.contains(target)) {
        setMenuThreadId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const threads = threadsData?.threads ?? [];
  const filteredThreads = chatSearchQuery.trim()
    ? threads.filter((t) =>
        t.title.toLowerCase().includes(chatSearchQuery.trim().toLowerCase()),
      )
    : threads;

  const readyDocsCount = (docsData?.documents ?? []).filter(
    (d) => d.status === 'ready',
  ).length;
  const memoriesCount = (memoriesData?.memories ?? []).length;

  const handleNewChat = () => {
    dispatch(requestNewChat());
    navigate('/');
  };

  const handleSearchChats = () => {
    setShowSearchInput(true);
    dispatch(requestSearchChatsFocus());
  };

  const handleSelectThread = (id: string) => {
    navigate(`/c/${id}`);
    dispatch(setMobileSidebarOpen(false));
  };

  const startRename = (id: string, currentTitle: string) => {
    setMenuThreadId(null);
    setEditingThreadId(id);
    setEditingTitle(currentTitle);
  };

  const submitRename = async (id: string) => {
    const trimmed = editingTitle.trim();
    setEditingThreadId(null);
    if (!trimmed) {
      return;
    }
    try {
      await renameThread({ threadId: id, title: trimmed }).unwrap();
    } catch {
      // ignore failed rename
    }
  };

  const handleDeleteThread = async (id: string) => {
    setMenuThreadId(null);
    const shouldGoHome = id === routeThreadId || threads.length <= 1;
    if (shouldGoHome) {
      dispatch(requestNewChat());
      navigate('/', { replace: true });
    }
    try {
      await deleteThread(id).unwrap();
      dispatch(
        apiSlice.util.invalidateTags([
          'Threads',
          'Memories',
          { type: 'ThreadMessages', id },
        ]),
      );
    } catch {
      // ignore failed delete
    }
  };

  const handleLogout = async () => {
    setAccountMenuOpen(false);
    await logout();
    navigate('/login', { replace: true });
  };

  const userInitial = (user?.name?.trim()[0] ?? 'K').toUpperCase();

  return (
    <aside className="flex h-full w-[288px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-sidebar)] select-none">
      {/* Header (56px) */}
      <div className="flex h-[56px] shrink-0 items-center justify-between px-3.5">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex items-center gap-2 rounded-[8px] px-1.5 py-1 hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
        >
          <KoraMark size={22} />
          <span className="font-serif-editorial text-[22px] font-medium leading-none text-[var(--text-primary)]">
            Kora AI
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            dispatch(toggleSidebar());
            dispatch(setMobileSidebarOpen(false));
          }}
          title="Collapse sidebar"
          aria-label="Collapse sidebar"
          className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <PanelLeftClose size={18} />
        </button>
      </div>

      {/* Primary Nav (real features only) */}
      <nav className="px-2.5 pb-3 space-y-0.5">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex h-[32px] w-full items-center gap-2.5 rounded-[8px] px-2.5 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
        >
          <Plus size={16} className="text-[var(--accent)] shrink-0" />
          <span>New chat</span>
        </button>

        <button
          type="button"
          onClick={handleSearchChats}
          className="flex h-[32px] w-full items-center gap-2.5 rounded-[8px] px-2.5 text-[14px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
        >
          <Search size={15} className="text-[var(--text-secondary)] shrink-0" />
          <span>Search chats</span>
        </button>

        <button
          type="button"
          onClick={() => {
            dispatch(openDrawer('documents'));
            dispatch(setMobileSidebarOpen(false));
          }}
          className={`flex h-[32px] w-full items-center justify-between rounded-[8px] px-2.5 text-[14px] transition-colors cursor-pointer ${
            activeDrawer === 'documents'
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
              : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <span className="flex items-center gap-2.5">
            <FileText
              size={15}
              className="text-[var(--text-secondary)] shrink-0"
            />
            <span>Documents</span>
          </span>
          {readyDocsCount > 0 && (
            <span className="rounded-full bg-[var(--bg-active)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
              {readyDocsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            dispatch(openDrawer('memories'));
            dispatch(setMobileSidebarOpen(false));
          }}
          className={`flex h-[32px] w-full items-center justify-between rounded-[8px] px-2.5 text-[14px] transition-colors cursor-pointer ${
            activeDrawer === 'memories'
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
              : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <span className="flex items-center gap-2.5">
            <Brain
              size={15}
              className="text-[var(--text-secondary)] shrink-0"
            />
            <span>Memories</span>
          </span>
          {memoriesCount > 0 && (
            <span className="rounded-full bg-[var(--bg-active)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
              {memoriesCount}
            </span>
          )}
        </button>
      </nav>

      {/* Chats History List */}
      <div className="flex-1 overflow-y-auto sidebar-scroll px-2.5 pt-1 pb-3">
        <div className="flex items-center justify-between px-2.5 pb-1.5">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            Chats
          </span>
          {showSearchInput && (
            <button
              type="button"
              onClick={() => {
                setShowSearchInput(false);
                dispatch(setChatSearchQuery(''));
              }}
              className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Close chat search"
            >
              <X size={13} />
            </button>
          )}
        </div>

        {showSearchInput && (
          <div className="px-1 pb-2">
            <input
              ref={searchInputRef}
              type="text"
              value={chatSearchQuery}
              onChange={(e) => dispatch(setChatSearchQuery(e.target.value))}
              placeholder="Filter chats..."
              className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--border-focus)]"
            />
          </div>
        )}

        {filteredThreads.length === 0 ? (
          <p className="px-2.5 py-3 text-[13px] text-[var(--text-tertiary)]">
            {chatSearchQuery.trim() ? 'No matching chats' : 'No chats yet'}
          </p>
        ) : (
          <div className="space-y-0.5">
            {filteredThreads.map((thread) => {
              const isActive = routeThreadId === thread.id;
              const isEditing = editingThreadId === thread.id;
              const isMenuOpen = menuThreadId === thread.id;

              return (
                <div
                  key={thread.id}
                  className={`group relative flex h-[32px] items-center rounded-[8px] px-2.5 transition-colors ${
                    isActive
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {isEditing ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submitRename(thread.id);
                      }}
                      className="flex w-full items-center gap-1"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onBlur={() => void submitRename(thread.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setEditingThreadId(null);
                          }
                        }}
                        className="w-full rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[13px] text-[var(--text-primary)] border border-[var(--border-focus)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        aria-label="Save title"
                      >
                        <Check size={14} />
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleSelectThread(thread.id)}
                        className="flex flex-1 min-w-0 items-center gap-2.5 text-left cursor-pointer"
                      >
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full border-[1.5px] ${
                            isActive
                              ? 'border-[var(--accent)]'
                              : 'border-[var(--text-tertiary)]'
                          }`}
                        />
                        <span className="thread-title-fade flex-1 truncate text-[14px] leading-none py-0.5">
                          {thread.title}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuThreadId(isMenuOpen ? null : thread.id);
                        }}
                        aria-label="Thread options"
                        className={`ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)] transition-opacity cursor-pointer ${
                          isMenuOpen
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                        }`}
                      >
                        <MoreHorizontal size={14} />
                      </button>

                      {isMenuOpen && (
                        <div
                          ref={threadMenuRef}
                          className="absolute right-1 top-8 z-30 w-36 rounded-[12px] border border-[var(--border)] bg-[var(--bg-surface)] p-1 shadow-[0_6px_20px_rgba(0,0,0,0.08)]"
                        >
                          <button
                            type="button"
                            onClick={() => startRename(thread.id, thread.title)}
                            className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <Pencil size={13} />
                            <span>Rename</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteThread(thread.id)}
                            className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[13px] text-[var(--accent)] hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <Trash2 size={13} />
                            <span>Delete</span>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer (56px) */}
      <div
        ref={accountMenuRef}
        className="relative flex h-[56px] shrink-0 items-center border-t border-[var(--border)] px-3"
      >
        <button
          type="button"
          onClick={() => setAccountMenuOpen((prev) => !prev)}
          className="flex w-full items-center justify-between rounded-[10px] px-2 py-1.5 hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--avatar-bg)] text-[12px] font-medium text-white">
              {userInitial}
            </span>
            <span className="truncate text-[14px] font-medium text-[var(--text-primary)]">
              {user?.name ?? 'Account'}
            </span>
          </span>
          <ChevronUp
            size={15}
            className={`text-[var(--text-secondary)] transition-transform duration-150 ${
              accountMenuOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {accountMenuOpen && (
          <div className="absolute bottom-[62px] left-3 right-3 z-30 rounded-[14px] border border-[var(--border)] bg-[var(--bg-surface)] p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.1)]">
            <div className="px-2.5 py-1.5 text-[12px] text-[var(--text-tertiary)] truncate border-b border-[var(--border)] mb-1">
              {user?.email}
            </div>
            <button
              type="button"
              onClick={() => dispatch(toggleTheme())}
              className="flex w-full items-center justify-between rounded-[8px] px-2.5 py-2 text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
                <span>{theme === 'light' ? 'Dark theme' : 'Light theme'}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-[13px] text-[var(--accent)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <LogOut size={14} />
              <span>Log out</span>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
