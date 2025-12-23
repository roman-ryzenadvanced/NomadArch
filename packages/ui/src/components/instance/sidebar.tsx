import { Component, createSignal, For, Show, createEffect } from "solid-js"
import {
  Files,
  Search,
  GitBranch,
  Play,
  Settings,
  ChevronRight,
  ChevronDown,
  Folder,
  User,
  FileCode,
  FileJson,
  FileText,
  Image as ImageIcon,
} from "lucide-solid"
import { serverApi } from "../../lib/api-client"

export interface FileNode {
  name: string
  type: "file" | "directory"
  path: string
  language?: string
  content?: string
  children?: FileNode[]
}

interface SidebarProps {
  instanceId: string
  onFileSelect: (file: FileNode) => void
  isOpen: boolean
  sessions: any[] // Existing sessions to display in one of the tabs
  activeSessionId?: string
  onSessionSelect: (id: string) => void
}

const getFileIcon = (fileName: string) => {
  if (fileName.endsWith(".tsx") || fileName.endsWith(".ts"))
    return <FileCode size={16} class="text-blue-400" />
  if (fileName.endsWith(".json")) return <FileJson size={16} class="text-yellow-400" />
  if (fileName.endsWith(".md")) return <FileText size={16} class="text-gray-400" />
  if (fileName.endsWith(".png") || fileName.endsWith(".jpg"))
    return <ImageIcon size={16} class="text-purple-400" />
  return <FileCode size={16} class="text-blue-300" />
}

const FileTree: Component<{ 
  node: FileNode; 
  depth: number; 
  onSelect: (f: FileNode) => void;
  instanceId: string;
}> = (props) => {
  const [isOpen, setIsOpen] = createSignal(props.depth === 0)
  const [children, setChildren] = createSignal<FileNode[]>([])
  const [isLoading, setIsLoading] = createSignal(false)

  const handleClick = async () => {
    if (props.node.type === "directory") {
      const nextOpen = !isOpen()
      setIsOpen(nextOpen)
      
      if (nextOpen && children().length === 0) {
        setIsLoading(true)
        try {
          const entries = await serverApi.listWorkspaceFiles(props.instanceId, props.node.path)
          setChildren(entries.map(e => ({
            name: e.name,
            type: e.type,
            path: e.path
          })))
        } catch (e) {
          console.error("Failed to list files", e)
        } finally {
          setIsLoading(false)
        }
      }
    } else {
      props.onSelect(props.node)
    }
  }

  return (
    <div>
      <div
        onClick={handleClick}
        class={`flex items-center py-1 px-2 cursor-pointer hover:bg-white/5 text-zinc-400 text-sm transition-colors rounded ${props.depth > 0 ? "ml-2" : ""}`}
      >
        <span class="mr-1 w-4 flex justify-center">
          <Show when={props.node.type === "directory"}>
            <Show when={isOpen()} fallback={<ChevronRight size={14} />}>
              <ChevronDown size={14} />
            </Show>
          </Show>
        </span>
        <span class="mr-2">
          <Show
            when={props.node.type === "directory"}
            fallback={getFileIcon(props.node.name)}
          >
            <Folder size={14} class="text-blue-500/80" />
          </Show>
        </span>
        <span class={props.node.type === "directory" ? "font-medium" : ""}>{props.node.name}</span>
        <Show when={isLoading()}>
          <span class="ml-2 w-3 h-3 border border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
        </Show>
      </div>
      <Show when={props.node.type === "directory" && isOpen()}>
        <div class="border-l border-white/5 ml-3">
          <For each={children()}>
            {(child) => <FileTree node={child} depth={props.depth + 1} onSelect={props.onSelect} instanceId={props.instanceId} />}
          </For>
        </div>
      </Show>
    </div>
  )
}

export const Sidebar: Component<SidebarProps> = (props) => {
  const [activeTab, setActiveTab] = createSignal("files")
  const [rootFiles, setRootFiles] = createSignal<FileNode[]>([])

  createEffect(async () => {
    if (props.instanceId) {
      try {
        const entries = await serverApi.listWorkspaceFiles(props.instanceId, ".")
        setRootFiles(entries.map(e => ({
          name: e.name,
          type: e.type,
          path: e.path
        })))
      } catch (e) {
        console.error("Failed to load root files", e)
      }
    }
  })

  return (
    <div
      class={`flex bg-[#111111] border-r border-white/5 transition-all duration-300 ease-in-out h-full ${props.isOpen ? "w-72" : "w-0 overflow-hidden"}`}
    >
      {/* Activity Bar */}
      <div class="w-14 border-r border-white/5 flex flex-col items-center py-4 space-y-6 shrink-0">
        <For
          each={[
            { id: "files", icon: Files },
            { id: "sessions", icon: User },
            { id: "search", icon: Search },
            { id: "git", icon: GitBranch },
            { id: "debug", icon: Play },
          ]}
        >
          {(item) => (
            <button
              onClick={() => setActiveTab(item.id)}
              class={`p-2 transition-all duration-200 relative ${activeTab() === item.id ? "text-white" : "text-zinc-500 hover:text-zinc-300"}`}
            >
              <item.icon size={22} strokeWidth={1.5} />
              <Show when={activeTab() === item.id}>
                <div class="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-6 bg-blue-500 rounded-r-full shadow-[0_0_10px_rgba(59,130,246,0.5)]" />
              </Show>
            </button>
          )}
        </For>
        <div class="mt-auto pb-2">
          <button class="text-zinc-500 hover:text-white transition-colors">
            <Settings size={22} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* Side Pane */}
      <div class="flex-1 flex flex-col py-3 min-w-0">
        <div class="px-4 mb-4 flex items-center justify-between">
          <h2 class="text-[10px] uppercase font-bold text-zinc-500 tracking-wider">
            {activeTab() === "files" ? "Explorer" : activeTab() === "sessions" ? "Sessions" : activeTab()}
          </h2>
        </div>
        <div class="flex-1 overflow-auto px-2">
          <Show when={activeTab() === "files"}>
            <For each={rootFiles()}>
              {(node) => <FileTree node={node} depth={0} onSelect={props.onFileSelect} instanceId={props.instanceId} />}
            </For>
          </Show>
          <Show when={activeTab() === "sessions"}>
             <div class="flex flex-col gap-1">
                <For each={props.sessions}>
                  {(session) => (
                    <div 
                      onClick={() => props.onSessionSelect(session.id)}
                      class={`px-3 py-1.5 rounded cursor-pointer text-sm transition-colors ${props.activeSessionId === session.id ? 'bg-blue-600/20 text-blue-400 border border-blue-500/20' : 'text-zinc-400 hover:bg-white/5'}`}
                    >
                      {session.title || session.id.slice(0, 8)}
                    </div>
                  )}
                </For>
             </div>
          </Show>
        </div>
      </div>
    </div>
  )
}
