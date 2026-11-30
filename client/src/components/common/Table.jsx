import React from 'react';

/**
 * Stitch-inspired Data Table Primitives
 * Row heights: 36px (compact) or 44px (standard)
 * Header: #F7F7F6 background with hairline divider
 * Tabular numerals enabled for columns
 */

export const Table = React.forwardRef(({
  children,
  className = '',
  containerClassName = '',
  ...props
}, ref) => (
  <div className={`w-full overflow-x-auto rounded-lg border border-border-default bg-surface-container-lowest ${containerClassName}`}>
    <table
      ref={ref}
      className={`w-full border-collapse text-left ${className}`}
      {...props}
    >
      {children}
    </table>
  </div>
));
Table.displayName = 'Table';

export const TableHeader = React.forwardRef(({
  children,
  className = '',
  ...props
}, ref) => (
  <thead
    ref={ref}
    className={`bg-surface-container-low border-b border-border-default ${className}`}
    {...props}
  >
    {children}
  </thead>
));
TableHeader.displayName = 'TableHeader';

export const TableBody = React.forwardRef(({
  children,
  className = '',
  ...props
}, ref) => (
  <tbody
    ref={ref}
    className={`divide-y divide-border-default bg-surface-container-lowest ${className}`}
    {...props}
  >
    {children}
  </tbody>
));
TableBody.displayName = 'TableBody';

export const TableRow = React.forwardRef(({
  children,
  className = '',
  density = 'standard', // compact: 36px, standard: 44px
  clickable = false,
  ...props
}, ref) => {
  const densityStyles = {
    compact: 'h-9',
    standard: 'h-11',
  };

  return (
    <tr
      ref={ref}
      className={`
        transition-colors hover:bg-surface-canvas
        ${clickable ? 'cursor-pointer' : ''}
        ${densityStyles[density] || densityStyles.standard}
        ${className}
      `}
      {...props}
    >
      {children}
    </tr>
  );
});
TableRow.displayName = 'TableRow';

export const TableHead = React.forwardRef(({
  children,
  className = '',
  align = 'left',
  ...props
}, ref) => {
  const alignStyles = {
    left: 'text-left',
    center: 'text-center',
    right: 'text-right',
  };

  return (
    <th
      ref={ref}
      className={`
        px-3.5 py-2 font-label-sm text-label-sm uppercase tracking-wider text-muted font-medium select-none
        ${alignStyles[align] || alignStyles.left}
        ${className}
      `}
      {...props}
    >
      {children}
    </th>
  );
});
TableHead.displayName = 'TableHead';

export const TableCell = React.forwardRef(({
  children,
  className = '',
  align = 'left',
  tabular = false,
  ...props
}, ref) => {
  const alignStyles = {
    left: 'text-left',
    center: 'text-center',
    right: 'text-right',
  };

  return (
    <td
      ref={ref}
      className={`
        px-3.5 py-2 text-body-md text-on-surface
        ${tabular ? 'tabular-nums' : ''}
        ${alignStyles[align] || alignStyles.left}
        ${className}
      `}
      {...props}
    >
      {children}
    </td>
  );
});
TableCell.displayName = 'TableCell';

export default Table;
