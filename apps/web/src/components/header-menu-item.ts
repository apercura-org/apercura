/**
 * Classes of a header menu's link (`HeaderMenu`), a row of Astryx's menu (`menu-item` in
 * theme.css, the current one in semibold), shared by the language and the country menus.
 * In a plain module, so the server components that print the links can import it.
 */
export const HEADER_MENU_ITEM = "menu-item justify-between gap-4";

/** Classes of the current choice printed on a header menu's toggle ("Langue : <b>Français</b>"). */
export const HEADER_MENU_VALUE = "font-medium text-ink";
