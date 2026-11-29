import "./button.css";

export function Button({ children, ...props }) {
  return (
    <button className="dh-button" type="button" {...props}>
      {children}
    </button>
  );
}
