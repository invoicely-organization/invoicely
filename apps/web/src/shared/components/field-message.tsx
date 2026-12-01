// The error text under a field; the field points to it with aria-describedby (ADR-001 §16).
export function FieldMessage(props: { readonly id: string; readonly children: string }) {
  return (
    <p id={props.id} className="text-sm text-destructive">
      {props.children}
    </p>
  );
}
