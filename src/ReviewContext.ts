import { createContext } from 'react';

// Opens the plan review dialog for a task. App provides it; task cards call it.
export const ReviewContext = createContext<(taskId: string) => void>(() => {});
