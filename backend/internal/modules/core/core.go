// Package core is the module for Instance identity and access control (Company Settings,
// User, Role, Permission, Session). Other modules may import only this root package; its
// sub-packages (store, httpapi) are private to the module.
package core

// Service is the module's public surface. It grows one use case at a time, starting with
// Provisioning and authentication in the next slice.
type Service interface{}
