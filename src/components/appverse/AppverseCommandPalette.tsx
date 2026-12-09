import { useNavigate } from "react-router-dom";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useAppverseShellContainer } from "./AppverseShellContainer";

export interface CommandPaletteItem {
  to: string;
  icon: React.ElementType;
  label: string;
}

export interface CommandPaletteSection {
  title: string;
  items: CommandPaletteItem[];
}

interface AppverseCommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Already permission-filtered navigation sections -- the same
   * `filteredSections` the workspace sidebar renders. The palette never
   * computes its own access rules; it only presents what the caller has
   * already decided this actor may see (H05/H06).
   */
  sections: CommandPaletteSection[];
}

/**
 * Global Ctrl/Cmd+K command palette (H05 · Command palette, H06 · Command
 * palette · no results). Navigates within the existing Central session --
 * it does not open a new session or bypass route guards, since every
 * destination it lists already passed the caller's own permission filter.
 */
export default function AppverseCommandPalette({ open, onOpenChange, sections }: AppverseCommandPaletteProps) {
  const navigate = useNavigate();
  const shellContainer = useAppverseShellContainer();

  const go = (to: string) => {
    onOpenChange(false);
    navigate(to);
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      container={shellContainer}
      title="Command palette"
      description="Search for a workspace, board, or tool and press Enter to navigate."
    >
      <CommandInput placeholder="Jump to a workspace, board, or tool..." />
      <CommandList>
        <CommandEmpty>No matching destination for this role.</CommandEmpty>
        {sections.map((section) => (
          <CommandGroup key={section.title} heading={section.title}>
            {section.items.map((item) => {
              const Icon = item.icon;
              return (
                <CommandItem
                  key={item.to}
                  value={`${section.title} ${item.label}`}
                  onSelect={() => {
                    go(item.to);
                  }}
                >
                  <Icon className="mr-2 h-4 w-4" aria-hidden="true" />
                  <span>{item.label}</span>
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
