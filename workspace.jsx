import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./src.jsx";
import { Feedback, useComments } from "./feedback.jsx";
import { useOrder } from "./library.jsx";

function Workspace() {
  const comments = useComments();
  const library = useOrder();
  return <App comments={comments} library={library} Feedback={Feedback} />;
}
createRoot(document.getElementById("root")).render(<Workspace />);
