import { useState, type HTMLAttributes, type ReactNode } from "react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  restrictToVerticalAxis,
  restrictToWindowEdges,
} from "@dnd-kit/modifiers";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { MusicTrack } from "@/types/music";

type RenderRow = (
  index: number,
  dragHandleProps?: HTMLAttributes<HTMLDivElement>
) => ReactNode;

function SortableRow({
  itemKey,
  index,
  renderRow,
}: {
  itemKey: string;
  index: number;
  renderRow: RenderRow;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: itemKey });
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition: isDragging ? transition : undefined,
        opacity: isDragging ? 0 : 1,
      }}
      {...attributes}
    >
      {renderRow(index, listeners ?? {})}
    </div>
  );
}

interface SortableTrackRowsProps {
  tracks: MusicTrack[];
  trackKeys: string[];
  onReorder: (tracks: MusicTrack[]) => void;
  renderRow: RenderRow;
  /** Lays out the visible rows; receives the renderer for a single row. */
  children: (renderSortableRow: (index: number) => ReactNode) => ReactNode;
}

/** Drag-to-reorder, loaded and mounted only while a list is being edited. */
export function SortableTrackRows({
  tracks,
  trackKeys,
  onReorder,
  renderRow,
  children,
}: SortableTrackRowsProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const activeIndex = activeKey === null ? -1 : trackKeys.indexOf(activeKey);

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveKey(null);
    if (!over || active.id === over.id) return;
    const from = trackKeys.indexOf(String(active.id));
    const to = trackKeys.indexOf(String(over.id));
    if (from !== -1 && to !== -1) onReorder(arrayMove(tracks, from, to));
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={({ active }) => setActiveKey(String(active.id))}
      onDragCancel={() => setActiveKey(null)}
      onDragEnd={handleDragEnd}
      id="dnd-context"
    >
      <SortableContext items={trackKeys} strategy={verticalListSortingStrategy}>
        {children((index) => (
          <SortableRow
            itemKey={trackKeys[index]}
            index={index}
            renderRow={renderRow}
          />
        ))}
      </SortableContext>
      <DragOverlay modifiers={[restrictToVerticalAxis, restrictToWindowEdges]}>
        {activeIndex >= 0 && (
          <div className="rounded-xl bg-card shadow-lg">
            {renderRow(activeIndex, {})}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
