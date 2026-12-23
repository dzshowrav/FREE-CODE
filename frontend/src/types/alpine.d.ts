import "react";

declare module "react" {
  interface HTMLAttributes<T> extends AriaAttributes, DOMAttributes<T> {
    "x-data"?: string;
    "x-show"?: string;
    "x-on:click"?: string;
    "x-transition"?: string;
  }
}
