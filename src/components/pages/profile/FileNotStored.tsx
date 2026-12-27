import { FILE_NOT_STORED } from '../../../shared/client-profile';

/** For a file that the record names and the server never received. The practice reads the same. */
export function FileNotStored({ name }: { name: string | undefined }) {
  return (
    <p className="text-xs text-orange-600">
      {name && `${name}: `}
      {FILE_NOT_STORED}
    </p>
  );
}
