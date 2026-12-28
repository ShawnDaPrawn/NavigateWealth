/**
 * The box for formatted text in an email or a message (Quill).
 *
 * Quill draws its own area to type in, which no `<Label>` beside it can reach,
 * so a screen reader said only "edit text". `label` gives the area its name.
 */
import * as React from 'react';
import ReactQuill from 'react-quill-new';
import 'react-quill-new/dist/quill.snow.css';

type FormattedTextBoxProps = Omit<React.ComponentPropsWithoutRef<typeof ReactQuill>, 'theme'> & {
  label: string;
};

export const FormattedTextBox = React.forwardRef<ReactQuill, FormattedTextBoxProps>(
  function FormattedTextBox({ label, ...props }, ref) {
    const quill = React.useRef<ReactQuill | null>(null);

    // After every render, because Quill builds the area anew when its settings change.
    React.useEffect(() => {
      const area = quill.current?.getEditor?.().root;
      area?.setAttribute('role', 'textbox');
      area?.setAttribute('aria-multiline', 'true');
      area?.setAttribute('aria-label', label);
    });

    return (
      <ReactQuill
        ref={(box) => {
          quill.current = box;
          if (typeof ref === 'function') ref(box);
          else if (ref) ref.current = box;
        }}
        theme="snow"
        {...props}
      />
    );
  },
);
