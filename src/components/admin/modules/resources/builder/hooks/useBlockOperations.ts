/**
 * The form builder's block operations: add, edit, move, duplicate, delete and
 * reorder blocks, put blocks into a conditional section, and save a block's
 * "show when" rule. Structural changes create an undo step; edits made while
 * typing merge into one. Moved out of FormBuilder.tsx unchanged, with the
 * rule save added.
 */
import { useCallback, type Dispatch, type SetStateAction } from 'react';
import type { BlockType, FormBlock } from '../types';
import { generateId, getInitialBlockData } from '../formBuilderModel';
import { withRule, type VisibilityRule } from '@/shared/forms/blockVisibility';

type BlocksUpdate = FormBlock[] | ((prev: FormBlock[]) => FormBlock[]);

interface Options {
  setBlocks: (action: BlocksUpdate) => void;
  setBlocksMerged: (action: BlocksUpdate) => void;
  selectedBlockId: string | null;
  setSelectedBlockId: Dispatch<SetStateAction<string | null>>;
}

export function useBlockOperations({
  setBlocks,
  setBlocksMerged,
  selectedBlockId,
  setSelectedBlockId,
}: Options) {
  // -- BLOCK OPERATIONS (structural -> `setBlocks` creates history entry) --

  const handleAddBlock = useCallback(
    (type: BlockType) => {
      const newBlock: FormBlock = {
        id: generateId(),
        type,
        data: getInitialBlockData(type),
      };

      // Insert after selected block if one is selected, otherwise append
      setBlocks((prevBlocks: FormBlock[]) => {
        if (selectedBlockId) {
          const selectedIndex = prevBlocks.findIndex((b) => b.id === selectedBlockId);
          if (selectedIndex !== -1) {
            const newBlocks = [...prevBlocks];
            newBlocks.splice(selectedIndex + 1, 0, newBlock);
            return newBlocks;
          }
        }
        return [...prevBlocks, newBlock];
      });
      setSelectedBlockId(newBlock.id);
    },
    [selectedBlockId, setBlocks, setSelectedBlockId],
  );

  // Property edits use merged updates (debounced history entries)
  const handleUpdateBlock = useCallback(
    (id: string, data: Record<string, unknown>) => {
      setBlocksMerged((prevBlocks: FormBlock[]) =>
        prevBlocks.map((b) => (b.id === id ? { ...b, data } : b)),
      );
    },
    [setBlocksMerged],
  );

  const handleDeleteBlock = useCallback(
    (id: string) => {
      setBlocks((prevBlocks: FormBlock[]) => prevBlocks.filter((b) => b.id !== id));
      setSelectedBlockId((prev) => (prev === id ? null : prev));
    },
    [setBlocks, setSelectedBlockId],
  );

  const handleMoveBlock = useCallback(
    (id: string, direction: 'up' | 'down') => {
      setBlocks((prevBlocks: FormBlock[]) => {
        const index = prevBlocks.findIndex((b) => b.id === id);
        if (index === -1) return prevBlocks;
        if (direction === 'up' && index === 0) return prevBlocks;
        if (direction === 'down' && index === prevBlocks.length - 1) return prevBlocks;

        const newBlocks = [...prevBlocks];
        const targetIndex = direction === 'up' ? index - 1 : index + 1;
        [newBlocks[index], newBlocks[targetIndex]] = [newBlocks[targetIndex], newBlocks[index]];
        return newBlocks;
      });
    },
    [setBlocks],
  );

  const handleDuplicateBlock = useCallback(
    (id: string) => {
      let duplicateId = '';
      setBlocks((prevBlocks: FormBlock[]) => {
        const index = prevBlocks.findIndex((b) => b.id === id);
        if (index === -1) return prevBlocks;

        const original = prevBlocks[index];
        duplicateId = generateId();
        const duplicate: FormBlock = {
          id: duplicateId,
          type: original.type,
          data: JSON.parse(JSON.stringify(original.data)),
          // A copy is shown when the original is.
          ...(original.visibilityRule
            ? { visibilityRule: JSON.parse(JSON.stringify(original.visibilityRule)) }
            : {}),
        };

        const newBlocks = [...prevBlocks];
        newBlocks.splice(index + 1, 0, duplicate);
        return newBlocks;
      });
      // Select the duplicate after state updates
      if (duplicateId) setSelectedBlockId(duplicateId);
    },
    [setBlocks, setSelectedBlockId],
  );

  const handleReorderBlocks = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex) return;
      setBlocks((prevBlocks: FormBlock[]) => {
        const newBlocks = [...prevBlocks];
        const [moved] = newBlocks.splice(fromIndex, 1);
        newBlocks.splice(toIndex, 0, moved);
        return newBlocks;
      });
    },
    [setBlocks],
  );

  // -- CONTAINER DROP OPERATIONS --

  /** Move an existing top-level block into a container's nested blocks */
  const handleMoveBlockToContainer = useCallback(
    (blockId: string, containerId: string) => {
      setBlocks((prevBlocks: FormBlock[]) => {
        // Find the block to move
        const blockToMove = prevBlocks.find((b) => b.id === blockId);
        if (!blockToMove) return prevBlocks;
        // Don't allow moving a container into itself
        if (blockId === containerId) return prevBlocks;
        // Don't move page_break or container blocks into containers
        if (
          blockToMove.type === 'page_break' ||
          blockToMove.type === 'container' ||
          blockToMove.type === 'repeater'
        ) {
          return prevBlocks;
        }

        // Remove from top-level
        const withoutBlock = prevBlocks.filter((b) => b.id !== blockId);

        // Add to container's nested blocks
        return withoutBlock.map((b) => {
          if (b.id === containerId && b.type === 'container') {
            const containerBlocks = (b.data.blocks as FormBlock[] | undefined) || [];
            return {
              ...b,
              data: {
                ...b.data,
                blocks: [...containerBlocks, blockToMove],
              },
            };
          }
          return b;
        });
      });
      setSelectedBlockId(containerId);
    },
    [setBlocks, setSelectedBlockId],
  );

  /** Create a new block from toolbox type and add it inside a container */
  const handleAddBlockToContainer = useCallback(
    (type: BlockType, containerId: string) => {
      // Don't allow structural blocks inside containers
      if (type === 'page_break' || type === 'container' || type === 'repeater') return;

      const newBlock: FormBlock = {
        id: generateId(),
        type,
        data: getInitialBlockData(type),
      };

      setBlocks((prevBlocks: FormBlock[]) =>
        prevBlocks.map((b) => {
          if (b.id === containerId && b.type === 'container') {
            const containerBlocks = (b.data.blocks as FormBlock[] | undefined) || [];
            return {
              ...b,
              data: {
                ...b.data,
                blocks: [...containerBlocks, newBlock],
              },
            };
          }
          return b;
        }),
      );
      setSelectedBlockId(containerId);
    },
    [setBlocks, setSelectedBlockId],
  );

  /** Handle toolbox drag-and-drop onto the canvas (not into a container) */
  const handleAddToolboxBlock = useCallback(
    (type: BlockType, atIndex?: number) => {
      const newBlock: FormBlock = {
        id: generateId(),
        type,
        data: getInitialBlockData(type),
      };

      setBlocks((prevBlocks: FormBlock[]) => {
        if (atIndex !== undefined && atIndex >= 0 && atIndex <= prevBlocks.length) {
          const newBlocks = [...prevBlocks];
          newBlocks.splice(atIndex, 0, newBlock);
          return newBlocks;
        }
        return [...prevBlocks, newBlock];
      });
      setSelectedBlockId(newBlock.id);
    },
    [setBlocks, setSelectedBlockId],
  );

  /** Saves a block's "show when" rule on the block, as one undo step. */
  const handleUpdateRule = useCallback(
    (id: string, rule: VisibilityRule | undefined) => {
      setBlocks((prevBlocks: FormBlock[]) =>
        prevBlocks.map((b) => (b.id === id ? withRule(b, rule) : b)),
      );
    },
    [setBlocks],
  );

  return {
    handleAddBlock,
    handleUpdateBlock,
    handleDeleteBlock,
    handleMoveBlock,
    handleDuplicateBlock,
    handleReorderBlocks,
    handleMoveBlockToContainer,
    handleAddBlockToContainer,
    handleAddToolboxBlock,
    handleUpdateRule,
  };
}
