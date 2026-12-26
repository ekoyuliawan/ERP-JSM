// A select of its own would hold a value that no screen reader hears.
// want: no-restricted-imports
import { Select } from 'antd';
// want: no-restricted-imports
import AntdSelect from 'antd/es/select';

export const choices = [Select, AntdSelect];
