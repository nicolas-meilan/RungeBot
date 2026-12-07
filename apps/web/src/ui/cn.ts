import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Joins class names, letting a later Tailwind class override an earlier one of the same property. */
export const cn = (...classes: ClassValue[]): string => twMerge(clsx(classes));
