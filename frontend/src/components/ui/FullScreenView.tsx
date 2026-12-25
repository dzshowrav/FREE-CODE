import React from "react";
import { SlideOverDrawer } from "./SlideOverDrawer";

interface FullScreenViewProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerActions?: React.ReactNode;
  scrollable?: boolean;
  children: React.ReactNode;
}

/**
 * Full-screen mobile / right Slide-Over Drawer on tablet & desktop.
 */
export const FullScreenView: React.FC<FullScreenViewProps> = (props) => {
  return <SlideOverDrawer {...props} />;
};
