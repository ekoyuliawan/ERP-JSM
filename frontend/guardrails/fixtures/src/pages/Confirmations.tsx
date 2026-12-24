// A confirmation of its own would not put the focus on Batal, nor give it back.
// want: no-restricted-imports
import { Popconfirm } from 'antd';
// want: no-restricted-imports
import AntdPopconfirm from 'antd/es/popconfirm';

export const confirmations = [Popconfirm, AntdPopconfirm];
